import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type {
  Appointment,
  AuditLogEntry,
  AuthUser,
  BodyAnnotationRecord,
  CashCustodyAccount,
  CashHandover,
  ClinicSettings,
  CollectionRequest,
  CurrencyCode,
  Invoice,
  FinancialMovement,
  PaymentSettlement,
  RefundRequest,
  PayrollRecord,
  MedicalAttachmentRecord,
  Patient,
  PaymentAllocation,
  PaymentMethod,
  PaymentMethodConfig,
  PaymentTransaction,
  PendingSyncOperation,
  RefundChannel,
  StaffUserAccount,
  SyncConflictDetails,
  TechnicalIssue,
  Therapist,
  TreatmentPlan,
  TreatmentPlanVersion,
  TreatmentRoomRecord,
  TreatmentSession,
  UserRole,
  WeightMeasurement,
} from '../src/types/clinic.ts';
import {
  deriveTreatmentDetailsSummary,
  sanitizeTreatmentEntries,
  type SessionDocumentationPayload,
} from '../src/utils/sessionDocumentation.ts';
import { validateWeightInput } from '../src/utils/weightTracking.ts';
import type { PermissionOverrides } from '../src/utils/permissions.ts';
import {
  canModifyUserPermissions,
  hasPermission,
} from '../src/utils/permissions.ts';
import {
  CLINIC_LOCATIONS,
  DEFAULT_PAYMENT_METHODS,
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
} from '../src/data/clinicSeed.ts';
import {
  canUserCollectPayments,
  computeCustodyDeltaFromAllocations,
  computeInvoiceDiscount,
  requiresTherapistLink,
  resolveInvoiceCurrency,
} from '../src/utils/clinicLogic.ts';
import {
  ASSIGNABLE_ROLES,
  canAccessAttachment,
  canAccessBodyAnnotation,
  canAccessPatientId,
  canAccessPlan,
  canAccessPlanVersion,
  canAccessSession,
  canReadClinicalRecord,
  canReadPatient,
  mergePatientUpdateForRole,
  projectAppointmentForRole,
  projectPatientForRole,
  projectSessionForRole,
  validateUserCreation,
  validateUserRoleChange,
} from './authorization.ts';

export interface StaffAccountRow {
  id: string;
  username: string;
  password_hash: string;
  role: UserRole;
  display_name: string;
  employee_id: string | null;
  therapist_id: string | null;
  title: string;
  initials: string;
  avatar_url: string | null;
  is_active?: number;
  must_change_password?: number;
  permissions_json?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

const ALL_VALID_ROLES: UserRole[] = [
  'owner',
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

const DB_PATH =
  process.env.CLINIC_DB_PATH ||
  path.resolve(process.cwd(), 'data', 'clinic-os.sqlite');

function toCents(amount: number | string): number {
  const num = typeof amount === 'number' ? amount : Number(amount);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100);
}

function fromCents(cents: number): number {
  return Math.round(cents) / 100;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const actualBuf = crypto.scryptSync(password, salt, 64);
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function sanitizeLogString(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  let text = String(raw).slice(0, 500);
  text = text.replace(
    /data:image\/[a-zA-Z0-9+.-]+;base64,[A-Za-z0-9+/=]+/gi,
    '[REDACTED_IMAGE_DATA]'
  );
  text = text.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED_TOKEN]');
  text = text.replace(
    /(password|passphrase|secret|token|cookie|authorization)\s*[:=]\s*[^\s,;]+/gi,
    '$1=[REDACTED]'
  );
  text = text.replace(/\b(?:\d[ -]*?){12,19}\b/g, '[REDACTED_CARD_OR_ACCOUNT]');
  text = text.replace(/\+?\d[\d\s()-]{7,}\d/g, '[REDACTED_PHONE]');
  return text;
}

const INITIAL_ROOMS: TreatmentRoomRecord[] = [
  {
    id: 'Room 1',
    name: 'Room 1',
    specialty: 'Orthopedic & Manual Bay',
    location: CLINIC_LOCATIONS[0],
    isActive: true,
  },
  {
    id: 'Room 2',
    name: 'Room 2',
    specialty: 'Sports & Rehab Gym',
    location: CLINIC_LOCATIONS[0],
    isActive: true,
  },
  {
    id: 'Home Visit',
    name: 'Home Visit',
    specialty: 'Mobile Home Rehabilitation',
    location: CLINIC_LOCATIONS[0],
    isActive: true,
  },
];

const INITIAL_SETTINGS: ClinicSettings = {
  id: 'clinic_default',
  selectedBodyModelId: 'standard-neutral',
  activeCurrency: 'EGP',
  enableLifestyleIntake: true,
  discountPolicy: {
    maxFixedDiscountEgp: 500,
    maxPercentDiscount: 25,
    requireReason: true,
    allowCashierDiscount: true,
  },
  printerConfig: {
    model: 'Xprinter XP-D200N',
    paperWidthMm: 80,
    connectionMode: 'browser-print',
    endpointUrl: 'http://localhost:9100/escpos',
    autoOpenCashDrawer: true,
    autoCutPaper: true,
  },
  paymentPermissions: {
    adminPaymentCollectorUserIds: [],
  },
  updatedAt: new Date().toISOString(),
  updatedBy: 'Dr. Clara Chen',
};

export class ClinicDatabase {
  public readonly db: DatabaseSync;
  public readonly dbPath: string;

  constructor(dbPath = DB_PATH, seedInitialData = true) {
    this.dbPath = dbPath;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    if (dbPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;');
    }
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.initSchema();
    if (seedInitialData) {
      this.seedIfEmpty();
    }
    this.ensureV3Migrations(seedInitialData);
  }

  public getDatabaseFilePath(): string {
    return this.dbPath;
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('owner', 'admin', 'cashier', 'receptionist', 'therapist', 'hr', 'it_support', 'doctor', 'doctor_assistant', 'accountant')),
        display_name TEXT NOT NULL,
        employee_id TEXT,
        therapist_id TEXT,
        title TEXT NOT NULL,
        initials TEXT NOT NULL,
        avatar_url TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        must_change_password INTEGER NOT NULL DEFAULT 0,
        password_changed_at TEXT,
        permissions_json TEXT,
        created_at TEXT,
        updated_at TEXT
      );

      CREATE TABLE IF NOT EXISTS login_rate_limits (
        rate_key TEXT PRIMARY KEY,
        attempts INTEGER NOT NULL,
        window_start INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS collection_requests (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        status TEXT NOT NULL,
        json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        session_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS patients (
        id TEXT PRIMARY KEY,
        json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS therapists (
        id TEXT PRIMARY KEY,
        json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS treatment_rooms (
        id TEXT PRIMARY KEY,
        json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS treatment_plans (
        id TEXT PRIMARY KEY,
        json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS treatment_sessions (
        id TEXT PRIMARY KEY,
        json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS appointments (
        id TEXT PRIMARY KEY,
        device_id TEXT NOT NULL,
        json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS invoices (
        id TEXT PRIMARY KEY,
        invoice_number TEXT UNIQUE NOT NULL,
        json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS payments (
        id TEXT PRIMARY KEY,
        receipt_number TEXT UNIQUE NOT NULL,
        invoice_id TEXT NOT NULL,
        idempotency_key TEXT UNIQUE,
        json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS cash_custody_accounts (
        id TEXT PRIMARY KEY,
        json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS cash_handovers (
        id TEXT PRIMARY KEY,
        idempotency_key TEXT UNIQUE,
        json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS financial_movements (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        movement_type TEXT NOT NULL,
        json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_financial_movements_status_created
        ON financial_movements (status, created_at DESC);

      CREATE TABLE IF NOT EXISTS payroll_records (
        id TEXT PRIMARY KEY,
        employee_id TEXT NOT NULL,
        period_start TEXT NOT NULL,
        period_end TEXT NOT NULL,
        status TEXT NOT NULL,
        json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS payment_settlements (
        id TEXT PRIMARY KEY,
        method TEXT NOT NULL,
        status TEXT NOT NULL,
        settlement_date TEXT NOT NULL,
        json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS refund_requests (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        idempotency_key TEXT UNIQUE NOT NULL,
        json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_payment_settlements_method_status
        ON payment_settlements (method, status, settlement_date DESC);

      CREATE INDEX IF NOT EXISTS idx_payroll_employee_period
        ON payroll_records (employee_id, period_start, period_end);

      CREATE TABLE IF NOT EXISTS medical_attachments (
        id TEXT PRIMARY KEY,
        patient_id TEXT NOT NULL,
        json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS body_annotations (
        id TEXT PRIMARY KEY,
        patient_id TEXT NOT NULL,
        session_id TEXT,
        json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        timestamp TEXT NOT NULL,
        json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS idempotency_records (
        idempotency_key TEXT PRIMARY KEY,
        operation_id TEXT,
        entity_type TEXT NOT NULL,
        response_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS technical_issues (
        id TEXT PRIMARY KEY,
        timestamp TEXT NOT NULL,
        status TEXT NOT NULL,
        severity TEXT NOT NULL,
        json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS clinic_settings (
        id TEXT PRIMARY KEY,
        json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS receipt_sequences (
        seq_key TEXT PRIMARY KEY,
        next_val INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS treatment_plan_versions (
        id TEXT PRIMARY KEY,
        plan_id TEXT NOT NULL,
        patient_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS payment_methods (
        id TEXT PRIMARY KEY,
        code TEXT UNIQUE NOT NULL,
        json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS patient_weight_measurements (
        id TEXT PRIMARY KEY,
        patient_id TEXT NOT NULL,
        weight_kg REAL NOT NULL,
        recorded_date TEXT NOT NULL,
        recorded_at TEXT NOT NULL,
        recorded_by_user_id TEXT NOT NULL,
        recorded_by_name TEXT NOT NULL,
        json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_patient_weight_patient_date
        ON patient_weight_measurements (patient_id, recorded_date, recorded_at);
    `);
    this.db
      .prepare("INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('migrated_v7_weight_measurements', 'true')")
      .run();

    // Additive migration: widen users.role CHECK constraint to all 10 enterprise roles while preserving all rows
    const usersSchema = this.db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
      .get() as { sql?: string } | undefined;
    if (
      usersSchema?.sql &&
      (!usersSchema.sql.includes("'admin'") ||
        !usersSchema.sql.includes("'cashier'") ||
        !usersSchema.sql.includes("'accountant'"))
    ) {
      const existingCols = (
        this.db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>
      ).map((c) => c.name);
      const colList = existingCols.join(', ');
      this.db.exec('PRAGMA foreign_keys = OFF;');
      this.inTransaction(() => {
        this.db.exec(`
          CREATE TABLE users_v5 (
            id TEXT PRIMARY KEY,
            username TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL CHECK(role IN ('owner', 'admin', 'cashier', 'receptionist', 'therapist', 'hr', 'it_support', 'doctor', 'doctor_assistant', 'accountant')),
            display_name TEXT NOT NULL,
            employee_id TEXT,
            therapist_id TEXT,
            title TEXT NOT NULL,
            initials TEXT NOT NULL,
            avatar_url TEXT,
            is_active INTEGER NOT NULL DEFAULT 1,
            must_change_password INTEGER NOT NULL DEFAULT 0,
            password_changed_at TEXT,
            permissions_json TEXT,
            created_at TEXT,
            updated_at TEXT
          );
          INSERT INTO users_v5 (${colList}) SELECT ${colList} FROM users;
          DROP TABLE users;
          ALTER TABLE users_v5 RENAME TO users;
          INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('migrated_v3_cashier_role', 'true');
          INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('migrated_v5_enterprise_roles', 'true');
        `);
        if (!existingCols.includes('is_active') || !existingCols.includes('created_at') || !existingCols.includes('updated_at')) {
          this.db
            .prepare("INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('migrated_v4_users_active', 'true')")
            .run();
        }
      });
      this.db.exec('PRAGMA foreign_keys = ON;');
    }

    // Additive migration: add is_active, created_at, updated_at, must_change_password, permissions_json to users table
    const userCols = (
      this.db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>
    ).map((c) => c.name);
    let addedV4Cols = false;
    if (!userCols.includes('is_active')) {
      this.db.exec('ALTER TABLE users ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;');
      addedV4Cols = true;
    }
    if (!userCols.includes('created_at')) {
      this.db.exec('ALTER TABLE users ADD COLUMN created_at TEXT;');
      addedV4Cols = true;
    }
    if (!userCols.includes('updated_at')) {
      this.db.exec('ALTER TABLE users ADD COLUMN updated_at TEXT;');
      addedV4Cols = true;
    }
    if (addedV4Cols) {
      this.db
        .prepare("INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('migrated_v4_users_active', 'true')")
        .run();
    }
    if (!userCols.includes('must_change_password')) {
      this.db.exec('ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;');
    }
    if (!userCols.includes('permissions_json')) {
      this.db.exec('ALTER TABLE users ADD COLUMN permissions_json TEXT;');
    }
    if (!userCols.includes('password_changed_at')) {
      this.db.exec('ALTER TABLE users ADD COLUMN password_changed_at TEXT;');
    }
    if (!userCols.includes('must_change_password') || !userCols.includes('permissions_json')) {
      this.db
        .prepare("INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('migrated_v6_user_security_cols', 'true')")
        .run();
    }

    // Migrate legacy treatment_plan_versions (treatment_plan_id/version_number/snapshot JSON) to v3 schema
    const tpvCols = (
      this.db.prepare('PRAGMA table_info(treatment_plan_versions)').all() as Array<{ name: string }>
    ).map((c) => c.name);
    if (tpvCols.includes('treatment_plan_id') || !tpvCols.includes('version')) {
      const oldRows = this.db
        .prepare('SELECT id, patient_id, json, created_at FROM treatment_plan_versions')
        .all() as Array<{ id: string; patient_id: string; json: string; created_at: string }>;
      this.inTransaction(() => {
        this.db.exec(`
          CREATE TABLE treatment_plan_versions_v3 (
            id TEXT PRIMARY KEY,
            plan_id TEXT NOT NULL,
            patient_id TEXT NOT NULL,
            version INTEGER NOT NULL,
            json TEXT NOT NULL,
            created_at TEXT NOT NULL
          );
        `);
        const ins = this.db.prepare(
          'INSERT INTO treatment_plan_versions_v3 (id, plan_id, patient_id, version, json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        );
        for (const r of oldRows) {
          const parsed = JSON.parse(r.json) as Record<string, unknown>;
          const snap =
            parsed.snapshot && typeof parsed.snapshot === 'object'
              ? (parsed.snapshot as Record<string, unknown>)
              : parsed;
          const planId = String(parsed.planId ?? parsed.treatmentPlanId ?? '');
          const version = Number(parsed.version ?? parsed.versionNumber ?? 1);
          const normalized: TreatmentPlanVersion = {
            id: String(parsed.id ?? r.id),
            planId,
            patientId: String(parsed.patientId ?? r.patient_id),
            version,
            title: String(snap.title ?? ''),
            diagnosis: String(snap.diagnosis ?? ''),
            packageName: String(snap.packageName ?? ''),
            totalSessions: Number(snap.totalSessions ?? 1),
            frequency: String(snap.frequency ?? snap.sessionFrequency ?? '3x weekly'),
            goals: String(snap.goals ?? ''),
            plannedInterventions: String(
              snap.plannedInterventions ?? 'Manual therapy & progressive therapeutic exercise'
            ),
            status: (snap.status as TreatmentPlan['status']) ?? 'Active',
            changeSummary: String(parsed.changeSummary ?? 'Migrated plan version'),
            updatedBy: String(parsed.updatedBy ?? parsed.editedByName ?? 'System Migration'),
            updatedAt: String(parsed.updatedAt ?? parsed.editedAt ?? r.created_at),
          };
          ins.run(normalized.id, normalized.planId, normalized.patientId, normalized.version, JSON.stringify(normalized), r.created_at);
        }
        this.db.exec(`
          DROP TABLE treatment_plan_versions;
          ALTER TABLE treatment_plan_versions_v3 RENAME TO treatment_plan_versions;
        `);
      });
    }

    // Migrate legacy payment_methods (with NOT NULL sort_order / is_active columns) to v3 schema
    const pmCols = (
      this.db.prepare('PRAGMA table_info(payment_methods)').all() as Array<{ name: string }>
    ).map((c) => c.name);
    if (pmCols.includes('sort_order') || pmCols.includes('is_active')) {
      const oldPms = this.db
        .prepare('SELECT id, code, json, updated_at FROM payment_methods')
        .all() as Array<{ id: string; code: string; json: string; updated_at: string }>;
      this.inTransaction(() => {
        this.db.exec(`
          CREATE TABLE payment_methods_v3 (
            id TEXT PRIMARY KEY,
            code TEXT UNIQUE NOT NULL,
            json TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
        `);
        const ins = this.db.prepare(
          'INSERT INTO payment_methods_v3 (id, code, json, updated_at) VALUES (?, ?, ?, ?)'
        );
        for (const r of oldPms) {
          const parsed = JSON.parse(r.json) as Record<string, unknown>;
          const normalized = {
            ...parsed,
            requiresReference: Boolean(parsed.requiresReference ?? parsed.requiresProof ?? false),
          };
          ins.run(r.id, r.code, JSON.stringify(normalized), r.updated_at);
        }
        this.db.exec(`
          DROP TABLE payment_methods;
          ALTER TABLE payment_methods_v3 RENAME TO payment_methods;
        `);
      });
    }
  }

  private seedIfEmpty(): void {
    const seededRow = this.db
      .prepare('SELECT value FROM schema_meta WHERE key = ?')
      .get('seeded_v1') as { value: string } | undefined;

    if (!seededRow) {
      const now = new Date().toISOString();
      this.inTransaction(() => {
        const upsertUser = this.db.prepare(
          `INSERT OR IGNORE INTO users (id, username, password_hash, role, display_name, employee_id, therapist_id, title, initials, avatar_url)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        upsertUser.run(
          'usr-owner',
          'clara.chen',
          hashPassword('ClinicOwner!2026'),
          'owner',
          'Dr. Clara Chen',
          'emp-3',
          'ther-1',
          'Clinic Director & Senior PT',
          'CC',
          '/src/assets/images/doctor_chief_surgeon_1794648265653.jpg'
        );
        upsertUser.run(
          'usr-reception',
          'layla.hassan',
          hashPassword('ClinicDesk!2026'),
          'receptionist',
          'Layla Hassan',
          'emp-1',
          null,
          'Lead Receptionist',
          'LH',
          null
        );
        upsertUser.run(
          'usr-reception-evening',
          'omar.mansoor',
          hashPassword('ClinicDesk!2026'),
          'receptionist',
          'Omar Al-Mansoor',
          'emp-2',
          null,
          'Evening Front Desk',
          'OM',
          null
        );
        upsertUser.run(
          'usr-therapist',
          'alex.bennett',
          hashPassword('ClinicPT!2026'),
          'therapist',
          'Dr. Alexander Bennett',
          null,
          'ther-2',
          'Senior Sports PT',
          'AB',
          '/src/assets/images/doctor_attending_male_1794648265960.jpg'
        );

        const insPatient = this.db.prepare(
          'INSERT OR IGNORE INTO patients (id, json, updated_at) VALUES (?, ?, ?)'
        );
        const insAttachment = this.db.prepare(
          'INSERT OR IGNORE INTO medical_attachments (id, patient_id, json, created_at) VALUES (?, ?, ?, ?)'
        );
        for (const p of INITIAL_PATIENTS) {
          insPatient.run(p.id, JSON.stringify(p), now);
          for (const d of p.documents) {
            const rec: MedicalAttachmentRecord = { ...d, patientId: p.id };
            insAttachment.run(d.id, p.id, JSON.stringify(rec), now);
          }
        }

        const insTher = this.db.prepare(
          'INSERT OR IGNORE INTO therapists (id, json, updated_at) VALUES (?, ?, ?)'
        );
        for (const t of INITIAL_THERAPISTS) {
          insTher.run(t.id, JSON.stringify(t), now);
        }

        const insRoom = this.db.prepare(
          'INSERT OR IGNORE INTO treatment_rooms (id, json, updated_at) VALUES (?, ?, ?)'
        );
        for (const r of INITIAL_ROOMS) {
          insRoom.run(r.id, JSON.stringify(r), now);
        }

        const insPlan = this.db.prepare(
          'INSERT OR IGNORE INTO treatment_plans (id, json, updated_at) VALUES (?, ?, ?)'
        );
        for (const pl of INITIAL_PLANS) {
          insPlan.run(pl.id, JSON.stringify(pl), now);
        }

        const insSess = this.db.prepare(
          'INSERT OR IGNORE INTO treatment_sessions (id, json, updated_at) VALUES (?, ?, ?)'
        );
        for (const s of INITIAL_SESSIONS) {
          insSess.run(s.id, JSON.stringify(s), now);
        }

        const insAppt = this.db.prepare(
          'INSERT OR IGNORE INTO appointments (id, device_id, json, updated_at) VALUES (?, ?, ?, ?)'
        );
        for (const a of INITIAL_APPOINTMENTS) {
          insAppt.run(a.id, 'clinic-seed', JSON.stringify(a), now);
        }

        const insInv = this.db.prepare(
          'INSERT OR IGNORE INTO invoices (id, invoice_number, json, updated_at) VALUES (?, ?, ?, ?)'
        );
        for (const inv of INITIAL_INVOICES) {
          insInv.run(inv.id, inv.invoiceNumber, JSON.stringify(inv), now);
        }

        const insPay = this.db.prepare(
          'INSERT OR IGNORE INTO payments (id, receipt_number, invoice_id, idempotency_key, json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        );
        for (const tx of INITIAL_TRANSACTIONS) {
          insPay.run(
            tx.id,
            tx.receiptNumber,
            tx.invoiceId,
            `seed:${tx.id}`,
            JSON.stringify(tx),
            now
          );
        }

        const insCust = this.db.prepare(
          'INSERT OR IGNORE INTO cash_custody_accounts (id, json, updated_at) VALUES (?, ?, ?)'
        );
        for (const c of INITIAL_CUSTODY_ACCOUNTS) {
          insCust.run(c.id, JSON.stringify(c), now);
        }

        const insHo = this.db.prepare(
          'INSERT OR IGNORE INTO cash_handovers (id, idempotency_key, json, created_at) VALUES (?, ?, ?, ?)'
        );
        for (const h of INITIAL_HANDOVERS) {
          insHo.run(h.id, `seed:${h.id}`, JSON.stringify(h), now);
        }

        this.db
          .prepare(
            'INSERT OR IGNORE INTO clinic_settings (id, json, updated_at) VALUES (?, ?, ?)'
          )
          .run(INITIAL_SETTINGS.id, JSON.stringify(INITIAL_SETTINGS), now);

        this.db
          .prepare('INSERT OR REPLACE INTO receipt_sequences (seq_key, next_val) VALUES (?, ?)')
          .run('RCP', 4100);
        this.db
          .prepare('INSERT OR REPLACE INTO receipt_sequences (seq_key, next_val) VALUES (?, ?)')
          .run('RFD', 1100);
        this.db
          .prepare('INSERT OR REPLACE INTO receipt_sequences (seq_key, next_val) VALUES (?, ?)')
          .run('INV', 1000);

        this.db
          .prepare('INSERT OR REPLACE INTO schema_meta (key, value) VALUES (?, ?)')
          .run('seeded_v1', 'true');
      });
    }
  }

  private ensureV3Migrations(seedInitialData = true): void {
    const now = new Date().toISOString();
    this.inTransaction(() => {
      if (seedInitialData) {
        // Idempotently ensure Nadia Farid (Clinic Operations Admin) exists
        this.db
          .prepare(
            `INSERT OR IGNORE INTO users (id, username, password_hash, role, display_name, employee_id, therapist_id, title, initials, avatar_url)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            'usr-admin',
            'nadia.admin',
            hashPassword('ClinicAdmin!2026'),
            'admin',
            'Nadia Farid',
            'emp-4',
            null,
            'Clinic Operations Admin',
            'NF',
            null
          );
      }

      // Always ensure baseline receipt sequences exist even on non-seeded test DBs
      this.db
        .prepare('INSERT OR IGNORE INTO receipt_sequences (seq_key, next_val) VALUES (?, ?)')
        .run('RCP', 4100);
      this.db
        .prepare('INSERT OR IGNORE INTO receipt_sequences (seq_key, next_val) VALUES (?, ?)')
        .run('RFD', 1100);
      this.db
        .prepare('INSERT OR IGNORE INTO receipt_sequences (seq_key, next_val) VALUES (?, ?)')
        .run('INV', 1000);

      // Idempotently ensure payment_methods is seeded and normalized
      const pmRows = this.db
        .prepare('SELECT id, code, json, updated_at FROM payment_methods')
        .all() as Array<{ id: string; code: string; json: string; updated_at: string }>;
      if (pmRows.length === 0) {
        const insPm = this.db.prepare(
          'INSERT OR IGNORE INTO payment_methods (id, code, json, updated_at) VALUES (?, ?, ?, ?)'
        );
        for (const pm of DEFAULT_PAYMENT_METHODS) {
          insPm.run(pm.id, pm.code, JSON.stringify(pm), now);
        }
      } else {
        const systemCodeMap: Record<string, string> = {
          'pm-cash': 'Cash',
          'pm-card': 'Card',
          'pm-instapay': 'InstaPay',
          'pm-bank': 'Bank Transfer',
          'pm-insurance': 'Insurance',
        };
        const updPm = this.db.prepare(
          'UPDATE payment_methods SET code = ?, json = ?, updated_at = ? WHERE id = ?'
        );
        for (const r of pmRows) {
          const parsed = JSON.parse(r.json) as Record<string, unknown>;
          const canonicalCode = systemCodeMap[r.id] ?? String(parsed.code ?? r.code);
          const isCash = Boolean(
            parsed.isCash ??
              parsed.affectsCashCustody ??
              (r.id === 'pm-cash' || canonicalCode.toLowerCase() === 'cash')
          );
          const requiresReference = Boolean(
            parsed.requiresReference ?? parsed.requiresProof ?? false
          );
          if (
            parsed.isCash !== isCash ||
            parsed.code !== canonicalCode ||
            r.code !== canonicalCode ||
            parsed.requiresReference === undefined
          ) {
            const normalized = {
              ...parsed,
              id: r.id,
              code: canonicalCode,
              isCash,
              requiresReference,
              createdAt: String(parsed.createdAt ?? parsed.updatedAt ?? r.updated_at ?? now),
              updatedAt: String(parsed.updatedAt ?? r.updated_at ?? now),
            };
            updPm.run(canonicalCode, JSON.stringify(normalized), r.updated_at ?? now, r.id);
          }
        }
      }

      // Idempotently ensure baseline treatment_plan_versions exist for every plan lacking versions
      const plans = this.readAllJson<TreatmentPlan>('treatment_plans');
      const hasVersionsStmt = this.db.prepare(
        'SELECT COUNT(*) AS cnt FROM treatment_plan_versions WHERE plan_id = ?'
      );
      const insPv = this.db.prepare(
        'INSERT OR IGNORE INTO treatment_plan_versions (id, plan_id, patient_id, version, json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      );
      for (const pl of plans) {
        const cntRow = hasVersionsStmt.get(pl.id) as { cnt: number };
        if (cntRow.cnt === 0) {
          const ver: TreatmentPlanVersion = {
            id: `pv-${pl.id}-v1`,
            planId: pl.id,
            patientId: pl.patientId,
            version: pl.currentVersion ?? 1,
            title: pl.title,
            diagnosis: pl.diagnosis,
            packageName: pl.packageName,
            totalSessions: pl.totalSessions,
            frequency: pl.frequency ?? '3x weekly',
            goals: pl.goals,
            plannedInterventions:
              pl.plannedInterventions ??
              'Manual therapy & progressive therapeutic exercise',
            status: pl.status,
            changeSummary: 'Initial treatment plan baseline',
            updatedBy: 'Dr. Clara Chen',
            updatedAt: `${pl.startDate}T09:00:00.000Z`,
          };
          insPv.run(ver.id, ver.planId, ver.patientId, ver.version, JSON.stringify(ver), now);
        }
      }

      // Non-destructively ensure clinic_settings row and new keys exist
      const settingsRow = this.db
        .prepare('SELECT json FROM clinic_settings WHERE id = ?')
        .get('clinic_default') as { json: string } | undefined;
      if (settingsRow) {
        const current = JSON.parse(settingsRow.json) as ClinicSettings;
        const merged: ClinicSettings = {
          ...INITIAL_SETTINGS,
          ...current,
          discountPolicy: {
            ...INITIAL_SETTINGS.discountPolicy!,
            ...(current.discountPolicy ?? {}),
          },
          printerConfig: {
            ...INITIAL_SETTINGS.printerConfig!,
            ...(current.printerConfig ?? {}),
          },
          paymentPermissions: {
            adminPaymentCollectorUserIds:
              current.paymentPermissions?.adminPaymentCollectorUserIds ?? [],
          },
        };
        this.db
          .prepare('INSERT OR REPLACE INTO clinic_settings (id, json, updated_at) VALUES (?, ?, ?)')
          .run(merged.id, JSON.stringify(merged), now);
      } else {
        this.db
          .prepare('INSERT OR IGNORE INTO clinic_settings (id, json, updated_at) VALUES (?, ?, ?)')
          .run(INITIAL_SETTINGS.id, JSON.stringify(INITIAL_SETTINGS), now);
      }

      // Additive backfill: if legacy patient records lack treatingTherapistId, infer from linked plan/appointment
      const v7Done = this.db
        .prepare("SELECT value FROM schema_meta WHERE key = 'migrated_v7_patient_treating_therapist'")
        .get() as { value: string } | undefined;
      if (!v7Done && seedInitialData) {
        const planRows = this.db
          .prepare('SELECT json FROM treatment_plans')
          .all() as Array<{ json: string }>;
        const therapistByPatient = new Map<string, string>();
        for (const r of planRows) {
          const pl = JSON.parse(r.json) as TreatmentPlan;
          if (pl.patientId && pl.therapistId && !therapistByPatient.has(pl.patientId)) {
            therapistByPatient.set(pl.patientId, pl.therapistId);
          }
        }
        const apptRows = this.db
          .prepare('SELECT json FROM appointments')
          .all() as Array<{ json: string }>;
        for (const r of apptRows) {
          const ap = JSON.parse(r.json) as Appointment;
          if (ap.patientId && ap.therapistId && !therapistByPatient.has(ap.patientId)) {
            therapistByPatient.set(ap.patientId, ap.therapistId);
          }
        }
        const patRows = this.db
          .prepare('SELECT id, json FROM patients')
          .all() as Array<{ id: string; json: string }>;
        const upd = this.db.prepare('UPDATE patients SET json = ?, updated_at = ? WHERE id = ?');
        for (const r of patRows) {
          const p = JSON.parse(r.json) as Patient;
          const inferred = therapistByPatient.get(p.id);
          if (!p.treatingTherapistId && inferred) {
            upd.run(JSON.stringify({ ...p, treatingTherapistId: inferred }), now, r.id);
          }
        }
        this.db
          .prepare('INSERT OR REPLACE INTO schema_meta (key, value) VALUES (?, ?)')
          .run('migrated_v7_patient_treating_therapist', 'true');
      }
    });
  }

  public inTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const result = fn();
      this.db.exec('COMMIT;');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK;');
      } catch {
        // already rolled back
      }
      throw err;
    }
  }

  public checkHealth(): { ok: boolean; sqliteOk: boolean; dbPath: string } {
    try {
      const row = this.db.prepare('SELECT 1 AS ok').get() as { ok: number } | undefined;
      return {
        ok: row?.ok === 1,
        sqliteOk: row?.ok === 1,
        dbPath: path.basename(this.dbPath),
      };
    } catch {
      return { ok: false, sqliteOk: false, dbPath: path.basename(this.dbPath) };
    }
  }

  public nextSequenceNumber(prefix: 'RCP' | 'RFD' | 'INV', dateStr = TODAY_DATE): string {
    const existing = this.db
      .prepare('SELECT next_val FROM receipt_sequences WHERE seq_key = ?')
      .get(prefix) as { next_val: number } | undefined;
    const val = (existing?.next_val ?? 1000) + 1;
    this.db
      .prepare('INSERT OR REPLACE INTO receipt_sequences (seq_key, next_val) VALUES (?, ?)')
      .run(prefix, val);
    const compactDate = dateStr.replace(/[^0-9]/g, '').slice(0, 8) || '20261114';
    const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
    return `${prefix}-${compactDate}-${String(val).padStart(4, '0')}${rand}`;
  }

  // Persistent SQLite Login Rate Limiting
  public isLoginRateLimited(
    rateKey: string,
    maxAttempts: number,
    windowMs: number,
    now = Date.now()
  ): boolean {
    const row = this.db
      .prepare('SELECT attempts, window_start FROM login_rate_limits WHERE rate_key = ?')
      .get(rateKey) as { attempts: number; window_start: number } | undefined;
    if (!row) return false;
    if (now - row.window_start >= windowMs) {
      this.db.prepare('DELETE FROM login_rate_limits WHERE rate_key = ?').run(rateKey);
      return false;
    }
    return row.attempts >= maxAttempts;
  }

  public recordLoginFailure(
    rateKey: string,
    windowMs: number,
    now = Date.now()
  ): number {
    return this.inTransaction(() => {
      const row = this.db
        .prepare('SELECT attempts, window_start FROM login_rate_limits WHERE rate_key = ?')
        .get(rateKey) as { attempts: number; window_start: number } | undefined;
      if (!row || now - row.window_start >= windowMs) {
        this.db
          .prepare(
            'INSERT OR REPLACE INTO login_rate_limits (rate_key, attempts, window_start) VALUES (?, 1, ?)'
          )
          .run(rateKey, now);
        return 1;
      }
      const nextAttempts = row.attempts + 1;
      this.db
        .prepare('UPDATE login_rate_limits SET attempts = ? WHERE rate_key = ?')
        .run(nextAttempts, rateKey);
      return nextAttempts;
    });
  }

  public clearLoginFailures(rateKey: string): void {
    this.db.prepare('DELETE FROM login_rate_limits WHERE rate_key = ?').run(rateKey);
  }

  // Auth queries
  public getUserByUsername(username: string): StaffAccountRow | null {
    const row = this.db
      .prepare('SELECT * FROM users WHERE LOWER(username) = ?')
      .get(username.trim().toLowerCase()) as StaffAccountRow | undefined;
    return row ?? null;
  }

  private parsePermissionsJson(raw?: string | null): PermissionOverrides | undefined {
    if (!raw) return undefined;
    try {
      const parsed = JSON.parse(raw) as PermissionOverrides;
      return parsed && typeof parsed === 'object' ? parsed : undefined;
    } catch {
      return undefined;
    }
  }

  public mapUserRow(row: StaffAccountRow): AuthUser {
    return {
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      role: row.role,
      employeeId: row.employee_id ?? undefined,
      therapistId: row.therapist_id ?? undefined,
      title: row.title,
      initials: row.initials,
      avatarUrl: row.avatar_url ?? undefined,
      mustChangePassword: row.must_change_password === 1,
      permissions: this.parsePermissionsJson(row.permissions_json),
    };
  }

  public createSession(userId: string): { sessionId: string; expiresAt: string } {
    const sessionId = crypto.randomBytes(32).toString('hex');
    const createdAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 12).toISOString();
    this.db
      .prepare(
        'INSERT INTO sessions (session_id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
      )
      .run(sessionId, userId, expiresAt, createdAt);
    return { sessionId, expiresAt };
  }

  public getSessionUser(sessionId: string): { sessionId: string; expiresAt: string; user: AuthUser } | null {
    if (!sessionId) return null;
    const row = this.db
      .prepare(
        `SELECT s.session_id, s.expires_at, u.*
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.session_id = ?`
      )
      .get(sessionId) as (StaffAccountRow & { session_id: string; expires_at: string }) | undefined;
    if (!row) return null;
    if (Date.parse(row.expires_at) <= Date.now() || row.is_active === 0) {
      this.db.prepare('DELETE FROM sessions WHERE session_id = ?').run(sessionId);
      return null;
    }
    return {
      sessionId: row.session_id,
      expiresAt: row.expires_at,
      user: this.mapUserRow(row),
    };
  }

  public deleteSession(sessionId: string): void {
    this.db.prepare('DELETE FROM sessions WHERE session_id = ?').run(sessionId);
  }

  public mapStaffAccount(row: Omit<StaffAccountRow, 'password_hash'>): StaffUserAccount {
    return {
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      role: row.role,
      employeeId: row.employee_id ?? undefined,
      therapistId: row.therapist_id ?? undefined,
      title: row.title,
      initials: row.initials,
      avatarUrl: row.avatar_url ?? undefined,
      isActive: row.is_active !== 0,
      mustChangePassword: row.must_change_password === 1,
      permissions: this.parsePermissionsJson(row.permissions_json),
      createdAt: row.created_at ?? undefined,
      updatedAt: row.updated_at ?? undefined,
    };
  }

  public getUserById(userId: string): StaffAccountRow | null {
    const row = this.db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(userId) as StaffAccountRow | undefined;
    return row ?? null;
  }

  public countActiveOwners(): number {
    const row = this.db
      .prepare(
        "SELECT COUNT(*) AS c FROM users WHERE role = 'owner' AND COALESCE(is_active, 1) = 1"
      )
      .get() as { c: number } | undefined;
    return row?.c ?? 0;
  }

  public listStaffUsers(): StaffUserAccount[] {
    const rows = this.db
      .prepare(
        `SELECT id, username, role, display_name, employee_id, therapist_id, title, initials, avatar_url, is_active, must_change_password, permissions_json, created_at, updated_at
         FROM users
         ORDER BY COALESCE(is_active, 1) DESC,
           CASE role
             WHEN 'owner' THEN 1
             WHEN 'admin' THEN 2
             WHEN 'cashier' THEN 3
             WHEN 'receptionist' THEN 4
             ELSE 5
           END,
           display_name ASC`
      )
      .all() as unknown as Array<Omit<StaffAccountRow, 'password_hash'>>;
    return rows.map((r) => this.mapStaffAccount(r));
  }

  private validateStaffPassword(password: string): void {
    if (typeof password !== 'string' || password.length < 8 || password.trim().length < 8) {
      throw new Error('ERR_WEAK_PASSWORD');
    }
    if (password.length > 128) {
      throw new Error('ERR_WEAK_PASSWORD');
    }
  }

  private validateStaffRole(role: string): UserRole {
    if (!ALL_VALID_ROLES.includes(role as UserRole)) {
      throw new Error('ERR_INVALID_ROLE');
    }
    return role as UserRole;
  }

  private deriveInitials(displayName: string, provided?: string): string {
    const clean = (provided ?? '').trim().toUpperCase().replace(/[^A-Z0-9\u0600-\u06FF]/g, '');
    if (clean.length >= 1) return clean.slice(0, 2);
    const words = displayName.trim().split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
    }
    return displayName.trim().slice(0, 2).toUpperCase() || 'ST';
  }

  public createStaffUserAtomic(params: {
    actor: AuthUser;
    deviceId: string;
    username: string;
    password: string;
    displayName: string;
    role: UserRole;
    title: string;
    employeeId?: string | null;
    therapistId?: string | null;
    initials?: string;
  }): StaffUserAccount {
    if (params.actor.role !== 'owner' && params.actor.role !== 'admin') {
      throw new Error('ERR_FORBIDDEN_ROLE');
    }
    const role = this.validateStaffRole(params.role);
    if (role === 'owner' && params.actor.role !== 'owner') {
      throw new Error('ERR_FORBIDDEN_OWNER_ONLY');
    }

    const username = String(params.username ?? '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
      throw new Error('ERR_INVALID_USERNAME');
    }

    const displayName = sanitizeLogString(String(params.displayName ?? '').trim());
    if (displayName.length < 2) {
      throw new Error('ERR_INVALID_DISPLAY_NAME');
    }

    const title = sanitizeLogString(String(params.title ?? '').trim());
    if (title.length < 2) {
      throw new Error('ERR_INVALID_TITLE');
    }

    this.validateStaffPassword(params.password);

    return this.inTransaction(() => {
      const dup = this.db
        .prepare('SELECT id FROM users WHERE LOWER(username) = ?')
        .get(username) as { id: string } | undefined;
      if (dup) {
        throw new Error('ERR_DUPLICATE_USERNAME');
      }

      const now = new Date().toISOString();
      const id = `usr-${crypto.randomUUID().slice(0, 12)}`;
      const needsEmployeeId =
        role === 'owner' || role === 'admin' || role === 'cashier' || role === 'receptionist';
      const employeeId =
        params.employeeId?.trim() ||
        (needsEmployeeId ? `emp-${crypto.randomUUID().slice(0, 8)}` : null);
      const therapistId = params.therapistId?.trim() || null;
      const initials = this.deriveInitials(displayName, params.initials);
      const passwordHash = hashPassword(params.password);

      this.db
        .prepare(
          `INSERT INTO users (id, username, password_hash, role, display_name, employee_id, therapist_id, title, initials, avatar_url, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 1, ?, ?)`
        )
        .run(
          id,
          username,
          passwordHash,
          role,
          displayName,
          employeeId,
          therapistId,
          title,
          initials,
          now,
          now
        );

      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: now,
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'user',
        entityId: id,
        action: 'create',
        summary: `Created staff account ${username} (${displayName}) with role ${role}`,
        afterValue: `username=${username} role=${role} active=1`,
        result: 'Success',
      });

      const created = this.getUserById(id)!;
      return this.mapStaffAccount(created);
    });
  }

  public updateStaffUserAtomic(params: {
    actor: AuthUser;
    deviceId: string;
    userId: string;
    displayName?: string;
    title?: string;
    role?: UserRole;
    employeeId?: string | null;
    therapistId?: string | null;
    initials?: string;
  }): StaffUserAccount {
    if (params.actor.role !== 'owner' && params.actor.role !== 'admin') {
      throw new Error('ERR_FORBIDDEN_ROLE');
    }

    return this.inTransaction(() => {
      const existing = this.getUserById(params.userId);
      if (!existing) {
        throw new Error('ERR_USER_NOT_FOUND');
      }

      const nextRole = params.role ? this.validateStaffRole(params.role) : existing.role;
      if ((existing.role === 'owner' || nextRole === 'owner') && params.actor.role !== 'owner') {
        throw new Error('ERR_FORBIDDEN_OWNER_ONLY');
      }

      const isCurrentlyActive = existing.is_active !== 0;
      if (
        existing.role === 'owner' &&
        isCurrentlyActive &&
        nextRole !== 'owner' &&
        this.countActiveOwners() <= 1
      ) {
        throw new Error('ERR_LAST_ACTIVE_OWNER');
      }

      const nextDisplayName =
        params.displayName !== undefined
          ? sanitizeLogString(params.displayName.trim())
          : existing.display_name;
      if (nextDisplayName.length < 2) {
        throw new Error('ERR_INVALID_DISPLAY_NAME');
      }

      const nextTitle =
        params.title !== undefined
          ? sanitizeLogString(params.title.trim())
          : existing.title;
      if (nextTitle.length < 2) {
        throw new Error('ERR_INVALID_TITLE');
      }

      const nextEmployeeId =
        params.employeeId !== undefined
          ? params.employeeId?.trim() || null
          : existing.employee_id;
      const nextTherapistId =
        params.therapistId !== undefined
          ? params.therapistId?.trim() || null
          : existing.therapist_id;
      const nextInitials =
        params.initials !== undefined
          ? this.deriveInitials(nextDisplayName, params.initials)
          : existing.initials;
      const now = new Date().toISOString();

      this.db
        .prepare(
          `UPDATE users
           SET display_name = ?, role = ?, title = ?, employee_id = ?, therapist_id = ?, initials = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          nextDisplayName,
          nextRole,
          nextTitle,
          nextEmployeeId,
          nextTherapistId,
          nextInitials,
          now,
          existing.id
        );

      const roleChanged = existing.role !== nextRole;
      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: now,
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'user',
        entityId: existing.id,
        action: roleChanged ? 'role_change' : 'update',
        summary: roleChanged
          ? `Changed role for ${existing.username} (${nextDisplayName}) from ${existing.role} to ${nextRole}`
          : `Updated staff profile for ${existing.username} (${nextDisplayName})`,
        beforeValue: `role=${existing.role} displayName=${existing.display_name} title=${existing.title}`,
        afterValue: `role=${nextRole} displayName=${nextDisplayName} title=${nextTitle}`,
        result: 'Success',
      });

      return this.mapStaffAccount(this.getUserById(existing.id)!);
    });
  }

  public setStaffUserActiveAtomic(params: {
    actor: AuthUser;
    deviceId: string;
    userId: string;
    isActive: boolean;
  }): StaffUserAccount {
    if (params.actor.role !== 'owner' && params.actor.role !== 'admin') {
      throw new Error('ERR_FORBIDDEN_ROLE');
    }

    return this.inTransaction(() => {
      const existing = this.getUserById(params.userId);
      if (!existing) {
        throw new Error('ERR_USER_NOT_FOUND');
      }

      if (existing.role === 'owner' && params.actor.role !== 'owner') {
        throw new Error('ERR_FORBIDDEN_OWNER_ONLY');
      }

      if (!params.isActive && existing.id === params.actor.id) {
        throw new Error('ERR_CANNOT_DEACTIVATE_SELF');
      }

      const wasActive = existing.is_active !== 0;
      if (
        !params.isActive &&
        existing.role === 'owner' &&
        wasActive &&
        this.countActiveOwners() <= 1
      ) {
        throw new Error('ERR_LAST_ACTIVE_OWNER');
      }

      const now = new Date().toISOString();
      this.db
        .prepare('UPDATE users SET is_active = ?, updated_at = ? WHERE id = ?')
        .run(params.isActive ? 1 : 0, now, existing.id);

      if (!params.isActive) {
        this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(existing.id);
      }

      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: now,
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'user',
        entityId: existing.id,
        action: params.isActive ? 'reactivate' : 'deactivate',
        summary: params.isActive
          ? `Reactivated staff account ${existing.username} (${existing.display_name})`
          : `Deactivated staff account ${existing.username} (${existing.display_name}) and revoked active sessions`,
        beforeValue: `active=${wasActive ? 1 : 0}`,
        afterValue: `active=${params.isActive ? 1 : 0}`,
        result: 'Success',
      });

      return this.mapStaffAccount(this.getUserById(existing.id)!);
    });
  }

  public resetStaffPasswordAtomic(params: {
    actor: AuthUser;
    deviceId: string;
    userId: string;
    newPassword: string;
    keepSessionId?: string;
  }): StaffUserAccount {
    if (params.actor.role !== 'owner' && params.actor.role !== 'admin') {
      throw new Error('ERR_FORBIDDEN_ROLE');
    }
    this.validateStaffPassword(params.newPassword);

    return this.inTransaction(() => {
      const existing = this.getUserById(params.userId);
      if (!existing) {
        throw new Error('ERR_USER_NOT_FOUND');
      }

      if (existing.role === 'owner' && params.actor.role !== 'owner') {
        throw new Error('ERR_FORBIDDEN_OWNER_ONLY');
      }

      const now = new Date().toISOString();
      const nextHash = hashPassword(params.newPassword);
      this.db
        .prepare('UPDATE users SET password_hash = ?, updated_at = ?, password_changed_at = ? WHERE id = ?')
        .run(nextHash, now, now, existing.id);

      // Immediately revoke active sessions so compromised credentials cannot persist
      if (params.keepSessionId && existing.id === params.actor.id) {
        this.db
          .prepare('DELETE FROM sessions WHERE user_id = ? AND session_id != ?')
          .run(existing.id, params.keepSessionId);
      } else {
        this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(existing.id);
      }

      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: now,
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'user',
        entityId: existing.id,
        action: 'password_reset',
        summary: `Reset password for staff account ${existing.username} (${existing.display_name}) and revoked sessions`,
        result: 'Success',
      });

      return this.mapStaffAccount(this.getUserById(existing.id)!);
    });
  }

  // Enterprise User Creation (Owner-only, mandatory temp password rotation, strict therapist validation)
  public createEnterpriseUserAtomic(params: {
    actor: AuthUser;
    deviceId: string;
    username: string;
    password: string;
    displayName: string;
    role: UserRole;
    title?: string;
    employeeId?: string | null;
    therapistId?: string | null;
    initials?: string;
  }): StaffUserAccount {
    const roleErr = validateUserCreation(params.actor, params.role);
    if (roleErr) {
      throw new Error(roleErr);
    }

    const username = String(params.username ?? '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
      throw new Error('ERR_INVALID_USERNAME');
    }

    const displayName = sanitizeLogString(String(params.displayName ?? '').trim());
    if (displayName.length < 2) {
      throw new Error('ERR_INVALID_DISPLAY_NAME');
    }

    this.validateStaffPassword(params.password);

    const role = params.role;
    const rawTitle = String(params.title ?? '').trim();
    const title = sanitizeLogString(rawTitle || role.replace(/_/g, ' '));

    return this.inTransaction(() => {
      const dup = this.db
        .prepare('SELECT id FROM users WHERE LOWER(username) = ?')
        .get(username) as { id: string } | undefined;
      if (dup) {
        throw new Error('ERR_USERNAME_TAKEN');
      }

      let resolvedTherapistId: string | null = null;
      if (requiresTherapistLink(role)) {
        const candidateTherId = String(params.therapistId ?? '').trim();
        if (!candidateTherId) {
          throw new Error('ERR_THERAPIST_REQUIRED');
        }
        const therRow = this.db
          .prepare('SELECT id FROM therapists WHERE id = ?')
          .get(candidateTherId) as { id: string } | undefined;
        if (!therRow) {
          throw new Error('ERR_THERAPIST_NOT_FOUND');
        }
        resolvedTherapistId = candidateTherId;
      }

      const now = new Date().toISOString();
      const id = `usr-${crypto.randomUUID().slice(0, 12)}`;
      const needsEmployeeId =
        role === 'admin' || role === 'cashier' || role === 'receptionist' || role === 'accountant';
      const employeeId =
        params.employeeId?.trim() ||
        (needsEmployeeId ? `emp-${crypto.randomUUID().slice(0, 8)}` : null);
      const initials = this.deriveInitials(displayName, params.initials);
      const passwordHash = hashPassword(params.password);

      this.db
        .prepare(
          `INSERT INTO users (id, username, password_hash, role, display_name, employee_id, therapist_id, title, initials, avatar_url, is_active, must_change_password, permissions_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 1, 1, NULL, ?, ?)`
        )
        .run(
          id,
          username,
          passwordHash,
          role,
          displayName,
          employeeId,
          resolvedTherapistId,
          title,
          initials,
          now,
          now
        );

      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: now,
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'user',
        entityId: id,
        action: 'user_create',
        summary: `Created staff account ${username} (${displayName}) with role ${role}`,
        afterValue: `username=${username} role=${role} mustChangePassword=1`,
        result: 'Success',
      });

      return this.mapStaffAccount(this.getUserById(id)!);
    });
  }

  public changeUserRoleAtomic(params: {
    actor: AuthUser;
    deviceId: string;
    userId: string;
    nextRole: UserRole;
  }): StaffUserAccount {
    return this.inTransaction(() => {
      const existing = this.getUserById(params.userId);
      if (!existing) {
        throw new Error('ERR_USER_NOT_FOUND');
      }

      const err = validateUserRoleChange(
        params.actor,
        { id: existing.id, role: existing.role },
        params.nextRole
      );
      if (err) {
        throw new Error(err);
      }

      const now = new Date().toISOString();
      this.db
        .prepare('UPDATE users SET role = ?, updated_at = ? WHERE id = ?')
        .run(params.nextRole, now, existing.id);

      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: now,
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'role',
        entityId: existing.id,
        action: 'role_change',
        summary: `Changed role for ${existing.username} (${existing.display_name}) from ${existing.role} to ${params.nextRole}`,
        beforeValue: `role=${existing.role}`,
        afterValue: `role=${params.nextRole}`,
        result: 'Success',
      });

      return this.mapStaffAccount(this.getUserById(existing.id)!);
    });
  }

  public updateUserPermissionsAtomic(params: {
    actor: AuthUser;
    deviceId: string;
    userId: string;
    permissions: PermissionOverrides;
  }): StaffUserAccount {
    return this.inTransaction(() => {
      const existing = this.getUserById(params.userId);
      if (!existing) {
        throw new Error('ERR_USER_NOT_FOUND');
      }
      const allowed = canModifyUserPermissions(
        params.actor,
        { id: existing.id, role: existing.role },
        params.permissions
      );
      if (!allowed) {
        throw new Error('ERR_PERMISSION_DENIED');
      }

      const now = new Date().toISOString();
      const serialized = JSON.stringify(params.permissions);
      this.db
        .prepare('UPDATE users SET permissions_json = ?, updated_at = ? WHERE id = ?')
        .run(serialized, now, existing.id);

      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: now,
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'rbac',
        entityId: existing.id,
        action: 'permission_change',
        summary: `Updated delegated permissions for ${existing.username} (${existing.display_name})`,
        beforeValue: existing.permissions_json ?? '{}',
        afterValue: serialized,
        result: 'Success',
      });

      return this.mapStaffAccount(this.getUserById(existing.id)!);
    });
  }

  public changeOwnPasswordAtomic(params: {
    actor: AuthUser;
    deviceId: string;
    currentPassword: string;
    newPassword: string;
  }): { sessionId: string; expiresAt: string; user: AuthUser } {
    return this.inTransaction(() => {
      const existing = this.getUserById(params.actor.id);
      if (!existing) {
        throw new Error('ERR_USER_NOT_FOUND');
      }
      if (!verifyPassword(params.currentPassword, existing.password_hash)) {
        throw new Error('ERR_INVALID_CURRENT_PASSWORD');
      }
      this.validateStaffPassword(params.newPassword);

      const now = new Date().toISOString();
      const nextHash = hashPassword(params.newPassword);
      this.db
        .prepare(
          'UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ?, password_changed_at = ? WHERE id = ?'
        )
        .run(nextHash, now, now, existing.id);

      // Rotate all prior sessions and issue a fresh session
      this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(existing.id);
      const freshSession = this.createSession(existing.id);
      const updatedUser = this.mapUserRow(this.getUserById(existing.id)!);

      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: now,
        actor: updatedUser.displayName,
        actorRole: updatedUser.role,
        deviceId: params.deviceId,
        entityType: 'user',
        entityId: updatedUser.id,
        action: 'password_change',
        summary: `User ${updatedUser.username} completed password change and rotated sessions`,
        result: 'Success',
      });

      return {
        sessionId: freshSession.sessionId,
        expiresAt: freshSession.expiresAt,
        user: updatedUser,
      };
    });
  }

  public listDemoAccounts(): Array<{
    username: string;
    role: UserRole;
    displayName: string;
    title: string;
  }> {
    const rows = this.db
      .prepare('SELECT username, role, display_name, title FROM users WHERE COALESCE(is_active, 1) = 1 ORDER BY id')
      .all() as Array<{
      username: string;
      role: UserRole;
      display_name: string;
      title: string;
    }>;
    return rows.map((r) => ({
      username: r.username,
      role: r.role,
      displayName: r.display_name,
      title: r.title,
    }));
  }

  // Entity Readers
  private readAllJson<T>(table: string, orderBy = 'rowid DESC'): T[] {
    const rows = this.db
      .prepare(`SELECT json FROM ${table} ORDER BY ${orderBy}`)
      .all() as Array<{ json: string }>;
    return rows.map((r) => JSON.parse(r.json) as T);
  }

  public getPatientById(id: string): Patient | null {
    const row = this.db
      .prepare('SELECT json FROM patients WHERE id = ?')
      .get(id) as { json: string } | undefined;
    return row ? (JSON.parse(row.json) as Patient) : null;
  }

  public listAuditLogs(): AuditLogEntry[] {
    return this.readAllJson<AuditLogEntry>('audit_logs', 'timestamp DESC');
  }

  public listCollectionRequests(user?: Pick<AuthUser, 'role' | 'therapistId'>): CollectionRequest[] {
    const all = this.readAllJson<CollectionRequest>('collection_requests', 'created_at DESC');
    if (!user) return all;
    if (user.role === 'therapist') {
      return all.filter((r) => r.therapistId === user.therapistId);
    }
    if (
      user.role === 'owner' ||
      user.role === 'admin' ||
      user.role === 'cashier' ||
      user.role === 'receptionist' ||
      user.role === 'accountant'
    ) {
      return all;
    }
    return [];
  }

  public createCollectionRequestAtomic(params: {
    actor: AuthUser;
    deviceId: string;
    sessionId: string;
    amountDue?: number;
    note?: string;
  }): { request: CollectionRequest; duplicate: boolean } {
    return this.inTransaction(() => {
      const sessRow = this.db
        .prepare('SELECT json FROM treatment_sessions WHERE id = ?')
        .get(params.sessionId) as { json: string } | undefined;
      if (!sessRow) {
        throw new Error('ERR_SESSION_NOT_FOUND');
      }
      const session = JSON.parse(sessRow.json) as TreatmentSession;
      if (session.status !== 'completed') {
        throw new Error('ERR_SESSION_NOT_COMPLETED');
      }

      if (
        params.actor.role === 'therapist' &&
        (!params.actor.therapistId || session.therapistId !== params.actor.therapistId)
      ) {
        throw new Error('ERR_FORBIDDEN_THERAPIST_ASSIGNMENT');
      }

      const existing = this.db
        .prepare(
          "SELECT json FROM collection_requests WHERE session_id = ? AND status IN ('pending', 'fulfilled')"
        )
        .get(session.id) as { json: string } | undefined;
      if (existing) {
        throw new Error('ERR_DUPLICATE_COLLECTION_REQUEST');
      }

      const now = new Date().toISOString();
      const request: CollectionRequest = {
        id: `cr-${crypto.randomUUID().slice(0, 10)}`,
        sessionId: session.id,
        patientId: session.patientId,
        therapistId: session.therapistId,
        amountDue: params.amountDue !== undefined ? Number(params.amountDue) : 0,
        note: sanitizeLogString(params.note ?? ''),
        status: 'pending',
        requestedByName: params.actor.displayName,
        requestedAt: now,
      };

      this.db
        .prepare(
          'INSERT INTO collection_requests (id, session_id, status, json, created_at) VALUES (?, ?, ?, ?, ?)'
        )
        .run(request.id, request.sessionId, request.status, JSON.stringify(request), now);

      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: now,
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'collection_request',
        entityId: request.id,
        action: 'create',
        summary: `Submitted front-desk collection hand-off for completed session ${session.id}`,
        result: 'Success',
      });

      return { request, duplicate: false };
    });
  }

  public fulfilCollectionRequestAtomic(params: {
    actor: AuthUser;
    deviceId: string;
    requestId: string;
    paymentTransactionId?: string;
  }): CollectionRequest {
    return this.inTransaction(() => {
      if (params.actor.role === 'therapist' || params.actor.role === 'doctor') {
        throw new Error('ERR_FORBIDDEN_ROLE');
      }

      const row = this.db
        .prepare('SELECT json FROM collection_requests WHERE id = ?')
        .get(params.requestId) as { json: string } | undefined;
      if (!row) {
        throw new Error('ERR_COLLECTION_REQUEST_NOT_FOUND');
      }
      const existing = JSON.parse(row.json) as CollectionRequest;

      const txId = String(params.paymentTransactionId ?? '').trim();
      if (!txId) {
        throw new Error('ERR_NO_LINKED_PAYMENT');
      }
      const txRow = this.db
        .prepare('SELECT json FROM payments WHERE id = ?')
        .get(txId) as { json: string } | undefined;
      if (!txRow) {
        throw new Error('ERR_NO_LINKED_PAYMENT');
      }
      const tx = JSON.parse(txRow.json) as PaymentTransaction;
      if (tx.type !== 'Payment' || tx.patientId !== existing.patientId) {
        throw new Error('ERR_NO_LINKED_PAYMENT');
      }

      const now = new Date().toISOString();
      const updated: CollectionRequest = {
        ...existing,
        status: 'fulfilled',
        linkedPaymentId: tx.id,
        fulfilledByName: params.actor.displayName,
        fulfilledAt: now,
      };
      this.db
        .prepare('UPDATE collection_requests SET status = ?, json = ? WHERE id = ?')
        .run(updated.status, JSON.stringify(updated), updated.id);

      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: now,
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'collection_request',
        entityId: updated.id,
        action: 'status_change',
        summary: `Fulfilled collection hand-off ${updated.id} linked to payment ${tx.receiptNumber}`,
        beforeValue: existing.status,
        afterValue: `fulfilled:${tx.id}`,
        result: 'Success',
      });

      return updated;
    });
  }

  public cancelCollectionRequestAtomic(params: {
    actor: AuthUser;
    deviceId: string;
    requestId: string;
  }): CollectionRequest {
    return this.inTransaction(() => {
      const row = this.db
        .prepare('SELECT json FROM collection_requests WHERE id = ?')
        .get(params.requestId) as { json: string } | undefined;
      if (!row) {
        throw new Error('ERR_COLLECTION_REQUEST_NOT_FOUND');
      }
      const existing = JSON.parse(row.json) as CollectionRequest;
      const now = new Date().toISOString();
      const updated: CollectionRequest = {
        ...existing,
        status: 'cancelled',
      };
      this.db
        .prepare('UPDATE collection_requests SET status = ?, json = ? WHERE id = ?')
        .run(updated.status, JSON.stringify(updated), updated.id);

      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: now,
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'collection_request',
        entityId: updated.id,
        action: 'status_change',
        summary: `Cancelled collection hand-off ${updated.id}`,
        beforeValue: existing.status,
        afterValue: 'cancelled',
        result: 'Success',
      });

      return updated;
    });
  }

  public getClinicSettings(): ClinicSettings {
    const row = this.db
      .prepare('SELECT json FROM clinic_settings WHERE id = ?')
      .get('clinic_default') as { json: string } | undefined;
    if (!row) return INITIAL_SETTINGS;
    const parsed = JSON.parse(row.json) as ClinicSettings;
    return {
      ...INITIAL_SETTINGS,
      ...parsed,
      discountPolicy: {
        ...INITIAL_SETTINGS.discountPolicy!,
        ...(parsed.discountPolicy ?? {}),
      },
      printerConfig: {
        ...INITIAL_SETTINGS.printerConfig!,
        ...(parsed.printerConfig ?? {}),
      },
      paymentPermissions: {
        adminPaymentCollectorUserIds:
          parsed.paymentPermissions?.adminPaymentCollectorUserIds ?? [],
      },
    };
  }

  public getClinicSettingsForRole(role: UserRole): ClinicSettings {
    const settings = this.getClinicSettings();
    if (role === 'owner') return settings;
    const { paymentPermissions: _stripped, ...rest } = settings;
    return rest;
  }

  public saveClinicSettings(settings: ClinicSettings): void {
    this.db
      .prepare('INSERT OR REPLACE INTO clinic_settings (id, json, updated_at) VALUES (?, ?, ?)')
      .run(settings.id, JSON.stringify(settings), new Date().toISOString());
  }

  public getFullState(
    roleOrUser: UserRole | AuthUser,
    actorEmployeeId?: string | null,
    actorTherapistId?: string | null
  ) {
    const actor: Pick<AuthUser, 'role' | 'employeeId' | 'therapistId' | 'permissions'> =
      typeof roleOrUser === 'string'
        ? {
            role: roleOrUser,
            employeeId: actorEmployeeId ?? undefined,
            therapistId: actorTherapistId ?? undefined,
          }
        : roleOrUser;
    const role = actor.role;
    const employeeId = actor.employeeId ?? null;

    const includeBillingData =
      role === 'owner' ||
      role === 'admin' ||
      role === 'cashier' ||
      role === 'receptionist' ||
      role === 'accountant' ||
      role === 'doctor';
    const includeClinicalEmr =
      role === 'owner' ||
      role === 'admin' ||
      role === 'therapist' ||
      role === 'doctor' ||
      role === 'doctor_assistant';
    const includeAudit =
      role === 'owner' ||
      role === 'admin' ||
      role === 'receptionist' ||
      role === 'hr' ||
      role === 'it_support' ||
      hasPermission(role, actor.permissions, 'auditLogs', 'view');
    const includeMonitoring =
      role === 'owner' ||
      role === 'admin' ||
      role === 'it_support' ||
      hasPermission(role, actor.permissions, 'monitoring', 'view');

    const allPatients = this.readAllJson<Patient>('patients');
    const patientsById = new Map(allPatients.map((p) => [p.id, p]));
    const patients =
      role === 'cashier' || role === 'accountant'
        ? allPatients.map((p) => ({
            ...p,
            diagnosis: '',
            medicalHistory: '',
            structuredMedicalHistory: undefined,
            chiefComplaint: undefined,
            lifestyleIntake: undefined,
            initialAssessment: '',
            clinicalEvaluationSummary: undefined,
            painBaselineVas: undefined,
            precautions: [],
            documents: [],
            clinicalNotes: [],
          }))
        : allPatients
            .map((p) => projectPatientForRole(p, actor))
            .filter((p): p is Patient => p !== null);

    const rawAppointments = this.readAllJson<Appointment>('appointments');
    const appointments =
      role === 'cashier' || role === 'accountant'
        ? []
        : rawAppointments
            .map((a) => projectAppointmentForRole(a, actor, patientsById.get(a.patientId)))
            .filter((a): a is Appointment => a !== null);

    const visibleAppointmentIds = new Set(appointments.map((a) => a.id));
    const deviceRows = this.db
      .prepare('SELECT id, device_id FROM appointments')
      .all() as Array<{ id: string; device_id: string }>;
    const appointmentDeviceMap: Record<string, string> = {};
    for (const r of deviceRows) {
      if (visibleAppointmentIds.has(r.id)) {
        appointmentDeviceMap[r.id] = r.device_id;
      }
    }

    const rawSessions = this.readAllJson<TreatmentSession>('treatment_sessions');
    const sessions =
      role === 'cashier' || role === 'accountant'
        ? []
        : rawSessions
            .map((s) => projectSessionForRole(s, actor, patientsById.get(s.patientId)))
            .filter((s): s is TreatmentSession => s !== null);

    const plans = includeClinicalEmr
      ? this.readAllJson<TreatmentPlan>('treatment_plans').filter((pl) =>
          canReadClinicalRecord(patientsById.get(pl.patientId), actor)
        )
      : [];
    const visiblePlanIds = new Set(plans.map((p) => p.id));

    const planVersions = includeClinicalEmr
      ? this.readAllJson<TreatmentPlanVersion>(
          'treatment_plan_versions',
          'version DESC, created_at DESC'
        ).filter((v) => visiblePlanIds.has(v.planId))
      : [];

    const attachments = includeClinicalEmr
      ? this.readAllJson<MedicalAttachmentRecord>('medical_attachments').filter(
          (att) =>
            (includeBillingData || att.category !== 'InstaPay Refund Proof') &&
            canReadClinicalRecord(patientsById.get(att.patientId), actor)
        )
      : [];

    const bodyAnnotations = includeClinicalEmr
      ? this.readAllJson<BodyAnnotationRecord>('body_annotations').filter((ann) =>
          canReadClinicalRecord(patientsById.get(ann.patientId), actor)
        )
      : [];

    const paymentMethods = this.readAllJson<PaymentMethodConfig>('payment_methods').sort(
      (a, b) => a.sortOrder - b.sortOrder
    );

    const allCustody = includeBillingData
      ? this.readAllJson<CashCustodyAccount>('cash_custody_accounts')
      : [];
    const custodyAccounts =
      role === 'cashier'
        ? employeeId
          ? allCustody.filter((a) => a.employeeId === employeeId)
          : []
        : allCustody;

    const allHandovers = includeBillingData
      ? this.readAllJson<CashHandover>('cash_handovers')
      : [];
    const handovers =
      role === 'cashier'
        ? employeeId
          ? allHandovers.filter(
              (h) => h.fromEmployeeId === employeeId || h.toEmployeeId === employeeId
            )
          : []
        : allHandovers;

    const weightMeasurements = includeClinicalEmr
      ? this.readAllJson<WeightMeasurement>(
          'patient_weight_measurements',
          'recorded_date DESC, recorded_at DESC'
        ).filter((w) => canReadClinicalRecord(patientsById.get(w.patientId), actor))
      : [];

    return {
      patients,
      therapists: this.readAllJson<Therapist>('therapists'),
      treatmentRooms: this.readAllJson<TreatmentRoomRecord>('treatment_rooms'),
      plans,
      planVersions,
      sessions,
      appointments,
      appointmentDeviceMap,
      attachments,
      bodyAnnotations,
      weightMeasurements,
      invoices: includeBillingData ? this.readAllJson<Invoice>('invoices') : [],
      transactions: includeBillingData
        ? this.readAllJson<PaymentTransaction>('payments')
        : [],
      collectionRequests: this.listCollectionRequests(actor),
      paymentMethods,
      custodyAccounts,
      handovers,
      auditLogs: includeAudit
        ? this.readAllJson<AuditLogEntry>('audit_logs', 'timestamp DESC')
        : [],
      technicalIssues: includeMonitoring
        ? this.readAllJson<TechnicalIssue>('technical_issues', 'timestamp DESC')
        : [],
      settings: this.getClinicSettingsForRole(role),
    };
  }

  public listFinancialMovements(): FinancialMovement[] {
    return this.readAllJson<FinancialMovement>('financial_movements', 'created_at DESC');
  }

  public createFinancialMovement(movement: FinancialMovement): FinancialMovement {
    this.db.prepare(
      'INSERT INTO financial_movements (id, status, movement_type, json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(movement.id, movement.status, movement.movementType, JSON.stringify(movement), movement.requestedAt, movement.requestedAt);
    return movement;
  }

  public transitionFinancialMovement(params: {
    id: string;
    nextStatus: FinancialMovement['status'];
    actorUserId: string;
    actorName: string;
    at: string;
    rejectionReason?: string;
    paidAt?: string;
    paidByName?: string;
    evidence?: FinancialMovement['evidence'];
  }): FinancialMovement | null {
    return this.inTransaction(() => {
      const row = this.db.prepare('SELECT json FROM financial_movements WHERE id = ?').get(params.id) as { json: string } | undefined;
      if (!row) return null;
      const current = JSON.parse(row.json) as FinancialMovement;
      const allowed: Record<FinancialMovement['status'], FinancialMovement['status'][]> = {
        draft: ['pending', 'cancelled'],
        pending: ['approved', 'rejected', 'cancelled'],
        approved: ['paid', 'cancelled'],
        rejected: [],
        paid: [],
        cancelled: [],
      };
      if (!allowed[current.status].includes(params.nextStatus)) throw new Error('ERR_INVALID_FINANCIAL_TRANSITION');
      const cashOutflowField =
        current.movementType === 'bank_deposit'
          ? 'cashDepositedToBank'
          : ['expense', 'withdrawal'].includes(current.movementType) && current.method === 'Cash'
            ? 'cashOtherOutflows'
            : null;
      if (params.nextStatus === 'paid' && cashOutflowField) {
        if (!current.custodyAccountId) throw new Error('ERR_CUSTODY_ACCOUNT_REQUIRED');
        const custodyRow = this.db.prepare('SELECT json FROM cash_custody_accounts WHERE id = ?')
          .get(current.custodyAccountId) as { json: string } | undefined;
        if (!custodyRow) throw new Error('ERR_CUSTODY_ACCOUNT_NOT_FOUND');
        const account = JSON.parse(custodyRow.json) as CashCustodyAccount;
        if (account.status !== 'Open') throw new Error('ERR_CUSTODY_ACCOUNT_CLOSED');
        if ((account.currency ?? 'EGP') !== current.currency) throw new Error('ERR_CUSTODY_CURRENCY_MISMATCH');
        const availableCents =
          toCents(account.openingBalance) +
          toCents(account.cashCollections) +
          toCents(account.cashReceivedFromHandover ?? 0) -
          toCents(account.cashRefunds ?? 0) -
          toCents(account.cashDepositedToBank ?? 0) -
          toCents(account.cashOtherOutflows ?? 0) -
          toCents(account.cashHandedOver);
        const outflowCents = toCents(current.amount);
        if (outflowCents <= 0 || outflowCents > availableCents) {
          throw new Error(cashOutflowField === 'cashDepositedToBank'
            ? 'ERR_BANK_DEPOSIT_EXCEEDS_CUSTODY'
            : 'ERR_CASH_OUTFLOW_EXCEEDS_CUSTODY');
        }
        const updatedAccount: CashCustodyAccount = {
          ...account,
          [cashOutflowField]: fromCents(toCents(account[cashOutflowField] ?? 0) + outflowCents),
        };
        this.db.prepare('UPDATE cash_custody_accounts SET json = ?, updated_at = ? WHERE id = ?')
          .run(JSON.stringify(updatedAccount), params.at, account.id);
      }
      const updated: FinancialMovement = {
        ...current,
        status: params.nextStatus,
        ...(params.nextStatus === 'approved' || params.nextStatus === 'rejected'
          ? { reviewedByUserId: params.actorUserId, reviewedByName: params.actorName, reviewedAt: params.at }
          : {}),
        ...(params.nextStatus === 'rejected' ? { rejectionReason: params.rejectionReason ?? '' } : {}),
        ...(params.nextStatus === 'paid'
          ? {
              paidAt: params.paidAt ?? params.at,
              paidByUserId: params.actorUserId,
              paidByName: params.paidByName ?? params.actorName,
              ...(params.evidence?.length ? { evidence: [...(current.evidence ?? []), ...params.evidence] } : {}),
            }
          : {}),
      };
      this.db.prepare('UPDATE financial_movements SET status = ?, json = ?, updated_at = ? WHERE id = ?')
        .run(updated.status, JSON.stringify(updated), params.at, params.id);
      return updated;
    });
  }

  public listPaymentTransactions(): PaymentTransaction[] {
    return this.readAllJson<PaymentTransaction>('payments', 'created_at DESC');
  }

  public listPaymentSettlements(): PaymentSettlement[] {
    return this.readAllJson<PaymentSettlement>('payment_settlements', 'created_at DESC');
  }

  public createPaymentSettlement(settlement: PaymentSettlement): PaymentSettlement {
    return this.inTransaction(() => {
      // Serialize the check-and-insert so two concurrent requests cannot reconcile
      // the same collection (or split allocation) into separate settlements.
      const existingRows = this.db.prepare(
        'SELECT json FROM payment_settlements'
      ).all() as Array<{ json: string }>;
      const usedTransactions = new Set<string>();
      const usedAllocations = new Set<string>();
      const transactionsWithSplitAllocations = new Set<string>();
      for (const row of existingRows) {
        const existing = JSON.parse(row.json) as PaymentSettlement;
        for (const id of existing.sourceTransactionIds ?? []) usedTransactions.add(id);
        for (const ref of existing.sourceAllocationRefs ?? []) {
          usedAllocations.add(`${ref.transactionId}:${ref.method}`);
          transactionsWithSplitAllocations.add(ref.transactionId);
        }
      }

      const sourceIds = settlement.sourceTransactionIds ?? [];
      const allocationRefs = settlement.sourceAllocationRefs ?? [];
      const allocationKeys = allocationRefs.map(ref => `${ref.transactionId}:${ref.method}`);
      if (
        new Set(sourceIds).size !== sourceIds.length ||
        new Set(allocationKeys).size !== allocationKeys.length ||
        sourceIds.some(id => usedTransactions.has(id) || transactionsWithSplitAllocations.has(id)) ||
        allocationKeys.some(key => usedAllocations.has(key)) ||
        allocationRefs.some(ref => usedTransactions.has(ref.transactionId)) ||
        sourceIds.some(id => allocationRefs.some(ref => ref.transactionId === id))
      ) {
        throw new Error('ERR_SETTLEMENT_SOURCE_ALREADY_RECONCILED');
      }

      this.db.prepare(
        'INSERT INTO payment_settlements (id, method, status, settlement_date, json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).run(settlement.id, settlement.method, settlement.status, settlement.settlementDate ?? settlement.requestedAt.slice(0, 10), JSON.stringify(settlement), settlement.requestedAt, settlement.requestedAt);
      return settlement;
    });
  }

  public confirmPaymentSettlement(params: {
    id: string;
    actorUserId: string;
    actorName: string;
    at: string;
    receivedAmount: number;
    bankReference?: string;
    evidence?: PaymentSettlement['evidence'];
    notes?: string;
    discrepancy: boolean;
  }): PaymentSettlement | null {
    return this.inTransaction(() => {
      const row = this.db.prepare('SELECT json FROM payment_settlements WHERE id = ?').get(params.id) as { json: string } | undefined;
      if (!row) return null;
      const current = JSON.parse(row.json) as PaymentSettlement;
      if (!['pending', 'requested', 'partially_settled'].includes(current.status)) throw new Error('ERR_SETTLEMENT_ALREADY_FINAL');
      const status: PaymentSettlement['status'] = params.discrepancy || Math.abs(params.receivedAmount - current.netAmount) > 0.009 ? 'discrepancy' : 'settled';
      const updated: PaymentSettlement = {
        ...current,
        receivedAmount: params.receivedAmount,
        receivedByEmployeeId: params.actorUserId,
        receivedByName: params.actorName,
        receivedAt: params.at,
        bankReference: params.bankReference ?? current.bankReference,
        evidence: params.evidence?.length ? [...current.evidence, ...params.evidence] : current.evidence,
        notes: params.notes ?? current.notes,
        status,
      };
      this.db.prepare('UPDATE payment_settlements SET status = ?, json = ?, updated_at = ? WHERE id = ?')
        .run(updated.status, JSON.stringify(updated), params.at, params.id);
      return updated;
    });
  }

  public listPayrollRecords(): PayrollRecord[] {
    return this.readAllJson<PayrollRecord>('payroll_records', 'created_at DESC');
  }

  public createPayrollRecord(record: PayrollRecord): PayrollRecord {
    return this.inTransaction(() => {
      const duplicate = this.db.prepare(
        "SELECT id FROM payroll_records WHERE employee_id = ? AND period_start = ? AND period_end = ? AND status NOT IN ('cancelled', 'rejected') LIMIT 1"
      ).get(record.employeeId, record.periodStart, record.periodEnd) as { id: string } | undefined;
      if (duplicate) throw new Error('ERR_PAYROLL_PERIOD_ALREADY_EXISTS');
      this.db.prepare(
        'INSERT INTO payroll_records (id, employee_id, period_start, period_end, status, json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(record.id, record.employeeId, record.periodStart, record.periodEnd, record.status, JSON.stringify(record), record.preparedAt, record.preparedAt);
      return record;
    });
  }

  public transitionPayrollRecord(params: {
    id: string;
    nextStatus: PayrollRecord['status'];
    actorUserId: string;
    actorName: string;
    at: string;
    paymentMethod?: PayrollRecord['paymentMethod'];
    paymentReference?: string;
  }): PayrollRecord | null {
    return this.inTransaction(() => {
      const row = this.db.prepare('SELECT json FROM payroll_records WHERE id = ?').get(params.id) as { json: string } | undefined;
      if (!row) return null;
      const current = JSON.parse(row.json) as PayrollRecord;
      const allowed: Record<PayrollRecord['status'], PayrollRecord['status'][]> = {
        draft: ['pending', 'cancelled'],
        pending: ['approved', 'rejected', 'cancelled'],
        approved: ['paid', 'cancelled'],
        rejected: [],
        paid: [],
        cancelled: [],
      };
      if (!allowed[current.status].includes(params.nextStatus)) throw new Error('ERR_INVALID_PAYROLL_TRANSITION');
      const updated: PayrollRecord = {
        ...current,
        status: params.nextStatus,
        ...(params.nextStatus === 'approved' || params.nextStatus === 'rejected'
          ? { approvedByUserId: params.actorUserId, approvedByName: params.actorName, approvedAt: params.at }
          : {}),
        ...(params.nextStatus === 'paid'
          ? { paidByUserId: params.actorUserId, paidByName: params.actorName, paidAt: params.at, paymentMethod: params.paymentMethod, paymentReference: params.paymentReference }
          : {}),
      };
      this.db.prepare('UPDATE payroll_records SET status = ?, json = ?, updated_at = ? WHERE id = ?')
        .run(updated.status, JSON.stringify(updated), params.at, params.id);
      return updated;
    });
  }

  public appendAuditLog(entry: AuditLogEntry): void {
    this.db
      .prepare('INSERT OR IGNORE INTO audit_logs (id, timestamp, json) VALUES (?, ?, ?)')
      .run(entry.id, entry.timestamp, JSON.stringify(entry));
  }

  public upsertTechnicalIssue(issue: TechnicalIssue): void {
    const clean: TechnicalIssue = {
      ...issue,
      description: sanitizeLogString(issue.description),
      module: sanitizeLogString(issue.module),
      errorCode: sanitizeLogString(issue.errorCode),
      resolutionNotes: sanitizeLogString(issue.resolutionNotes),
    };
    this.db
      .prepare(
        'INSERT OR REPLACE INTO technical_issues (id, timestamp, status, severity, json) VALUES (?, ?, ?, ?, ?)'
      )
      .run(clean.id, clean.timestamp, clean.status, clean.severity, JSON.stringify(clean));
  }

  public listTechnicalIssues(): TechnicalIssue[] {
    return this.readAllJson<TechnicalIssue>('technical_issues', 'timestamp DESC');
  }

  // Atomic Payment Settlement
  public recordPaymentAtomic(params: {
    actor: AuthUser;
    deviceId: string;
    invoiceId: string;
    patientId: string;
    amount: number;
    method: PaymentMethod;
    notes: string;
    idempotencyKey: string;
    clientTxId?: string;
    date?: string;
    timestamp?: string;
  }): {
    duplicate: boolean;
    transaction: PaymentTransaction;
    invoice: Invoice;
    updatedCustody: CashCustodyAccount | null;
  } {
    return this.inTransaction(() => {
      const existingIdem = this.db
        .prepare('SELECT response_json FROM idempotency_records WHERE idempotency_key = ?')
        .get(params.idempotencyKey) as { response_json: string } | undefined;
      if (existingIdem) {
        const parsed = JSON.parse(existingIdem.response_json) as {
          transaction: PaymentTransaction;
          invoice: Invoice;
          updatedCustody: CashCustodyAccount | null;
        };
        return { duplicate: true, ...parsed };
      }

      const invRow = this.db
        .prepare('SELECT json FROM invoices WHERE id = ?')
        .get(params.invoiceId) as { json: string } | undefined;
      if (!invRow) {
        throw new Error('ERR_INVOICE_NOT_FOUND');
      }
      const invoice = JSON.parse(invRow.json) as Invoice;
      if (params.patientId && params.patientId !== invoice.patientId) {
        throw new Error('ERR_INVOICE_PATIENT_MISMATCH');
      }
      if (invoice.status === 'Refunded') {
        throw new Error('ERR_INVOICE_REFUNDED');
      }

      const amountCents = toCents(params.amount);
      const remainingCents = toCents(invoice.totalAmount) - toCents(invoice.paidAmount);
      if (amountCents <= 0) {
        throw new Error('ERR_INVALID_PAYMENT_AMOUNT');
      }
      if (amountCents > remainingCents) {
        throw new Error('ERR_OVERPAYMENT_REJECTED');
      }

      const configuredMethods = this.listPaymentMethods();
      const matchedMethod = configuredMethods.find(
        (m) => m.code.toLowerCase() === String(params.method).toLowerCase()
      );
      if (!matchedMethod) {
        throw new Error('ERR_INVALID_PAYMENT_METHOD');
      }
      if (!matchedMethod.isActive) {
        throw new Error('ERR_PAYMENT_METHOD_INACTIVE');
      }

      const invoiceCurrency: CurrencyCode = resolveInvoiceCurrency(invoice);
      if (!params.actor.employeeId) throw new Error('ERR_EMPLOYEE_LINK_REQUIRED');
      const collectorEmployeeId = params.actor.employeeId;
      let updatedCustody: CashCustodyAccount | null = null;
      const isCashMethod = matchedMethod.isCash;
      if (isCashMethod) {
        const custRows = this.db
          .prepare('SELECT json FROM cash_custody_accounts')
          .all() as Array<{ json: string }>;
        const accounts = custRows.map((r) => JSON.parse(r.json) as CashCustodyAccount);
        const drawer = accounts.find(
          (a) =>
            a.employeeId === collectorEmployeeId &&
            a.status === 'Open' &&
            (a.currency ?? 'EGP') === invoiceCurrency
        );
        if (!drawer) {
          throw new Error('ERR_NO_OPEN_CUSTODY_DRAWER');
        }
        updatedCustody = {
          ...drawer,
          cashCollections: fromCents(toCents(drawer.cashCollections) + amountCents),
        };
        this.db
          .prepare('INSERT OR REPLACE INTO cash_custody_accounts (id, json, updated_at) VALUES (?, ?, ?)')
          .run(updatedCustody.id, JSON.stringify(updatedCustody), new Date().toISOString());
      }

      const txDate = params.date ?? TODAY_DATE;
      const receiptNumber = this.nextSequenceNumber('RCP', txDate);
      const txId = params.clientTxId || `tx-${crypto.randomUUID()}`;
      const newTx: PaymentTransaction = {
        id: txId,
        receiptNumber,
        processedAt: new Date().toISOString(),
        invoiceId: invoice.id,
        patientId: params.patientId || invoice.patientId,
        amount: fromCents(amountCents),
        currency: invoiceCurrency,
        method: params.method,
        type: 'Payment',
        date: txDate,
        timestamp: params.timestamp ?? new Date().toTimeString().slice(0, 5),
        collectedByEmployeeId: collectorEmployeeId,
        authorizedByEmployeeId: params.actor.id,
        authorizedByName: params.actor.displayName,
        notes: sanitizeLogString(params.notes),
        idempotencyKey: params.idempotencyKey,
      };

      const nextPaidCents = toCents(invoice.paidAmount) + amountCents;
      const nextInvoice: Invoice = {
        ...invoice,
        paidAmount: fromCents(nextPaidCents),
        status:
          nextPaidCents >= toCents(invoice.totalAmount)
            ? 'Paid'
            : nextPaidCents > 0
              ? 'Partial'
              : 'Unpaid',
      };

      const now = new Date().toISOString();
      this.db
        .prepare(
          'INSERT INTO payments (id, receipt_number, invoice_id, idempotency_key, json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .run(
          newTx.id,
          newTx.receiptNumber,
          newTx.invoiceId,
          params.idempotencyKey,
          JSON.stringify(newTx),
          now
        );
      this.db
        .prepare('INSERT OR REPLACE INTO invoices (id, invoice_number, json, updated_at) VALUES (?, ?, ?, ?)')
        .run(nextInvoice.id, nextInvoice.invoiceNumber, JSON.stringify(nextInvoice), now);

      const auditEntry: AuditLogEntry = {
        id: `aud-${crypto.randomUUID()}`,
        timestamp: now,
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'payment',
        entityId: newTx.id,
        action: 'payment',
        summary: `Collected ${params.method} payment ${newTx.currency ?? 'EGP'} ${fromCents(amountCents).toFixed(2)} (${receiptNumber})`,
        beforeValue: `paid=${invoice.paidAmount.toFixed(2)} status=${invoice.status}`,
        afterValue: `paid=${nextInvoice.paidAmount.toFixed(2)} status=${nextInvoice.status}`,
        result: 'Success',
      };
      this.appendAuditLog(auditEntry);

      const resultPayload = {
        transaction: newTx,
        invoice: nextInvoice,
        updatedCustody,
      };
      this.db
        .prepare(
          'INSERT INTO idempotency_records (idempotency_key, operation_id, entity_type, response_json, created_at) VALUES (?, ?, ?, ?, ?)'
        )
        .run(
          params.idempotencyKey,
          newTx.id,
          'payment',
          JSON.stringify(resultPayload),
          now
        );

      return { duplicate: false, ...resultPayload };
    });
  }

  public listRefundRequests(): RefundRequest[] {
    return this.readAllJson<RefundRequest>('refund_requests', 'created_at DESC');
  }

  public getRefundRequest(id: string): RefundRequest | null {
    const row = this.db.prepare('SELECT json FROM refund_requests WHERE id = ?').get(id) as { json: string } | undefined;
    return row ? JSON.parse(row.json) as RefundRequest : null;
  }

  public createRefundRequestAtomic(request: RefundRequest): RefundRequest {
    return this.inTransaction(() => {
      const existing = this.db.prepare('SELECT json FROM refund_requests WHERE idempotency_key = ?')
        .get(request.idempotencyKey) as { json: string } | undefined;
      if (existing) {
        const prior = JSON.parse(existing.json) as RefundRequest;
        if (prior.requestedByUserId !== request.requestedByUserId) throw new Error('ERR_IDEMPOTENCY_KEY_CONFLICT');
        return prior;
      }
      const invoiceRow = this.db.prepare('SELECT json FROM invoices WHERE id = ?')
        .get(request.invoiceId) as { json: string } | undefined;
      if (!invoiceRow) throw new Error('ERR_INVOICE_NOT_FOUND');
      const invoice = JSON.parse(invoiceRow.json) as Invoice;
      if (invoice.patientId !== request.patientId) throw new Error('ERR_INVOICE_PATIENT_MISMATCH');
      if (request.amount <= 0) throw new Error('ERR_INVALID_REFUND_AMOUNT');
      if (!request.notes.trim()) throw new Error('ERR_REFUND_REASON_REQUIRED');
      if (request.refundChannel === 'InstaPay' && !request.proofAttachment?.dataUrl) {
        throw new Error('ERR_INSTAPAY_PROOF_REQUIRED');
      }
      const pendingRows = this.db.prepare("SELECT json FROM refund_requests WHERE status = 'pending'")
        .all() as Array<{ json: string }>;
      const pendingCents = pendingRows.reduce((sum, row) => {
        const item = JSON.parse(row.json) as RefundRequest;
        return sum + (item.invoiceId === request.invoiceId ? toCents(item.amount) : 0);
      }, 0);
      if (pendingCents + toCents(request.amount) > toCents(invoice.paidAmount)) {
        throw new Error('ERR_OVER_REFUND_REJECTED');
      }
      if (request.linkedPaymentId) {
        const linked = this.db.prepare('SELECT json FROM payments WHERE id = ? AND invoice_id = ?')
          .get(request.linkedPaymentId, request.invoiceId) as { json: string } | undefined;
        if (!linked || (JSON.parse(linked.json) as PaymentTransaction).type !== 'Payment') {
          throw new Error('ERR_LINKED_PAYMENT_NOT_FOUND');
        }
        const linkedPayment = JSON.parse(linked.json) as PaymentTransaction;
        const allInvoicePayments = this.db.prepare('SELECT json FROM payments WHERE invoice_id = ?')
          .all(request.invoiceId) as Array<{ json: string }>;
        const refundedCents = allInvoicePayments
          .map(row => JSON.parse(row.json) as PaymentTransaction)
          .filter(item => item.type === 'Refund' && item.linkedPaymentId === linkedPayment.id)
          .reduce((sum, item) => sum + toCents(item.amount), 0);
        const pendingLinkedCents = pendingRows
          .map(row => JSON.parse(row.json) as RefundRequest)
          .filter(item => item.linkedPaymentId === linkedPayment.id)
          .reduce((sum, item) => sum + toCents(item.amount), 0);
        if (toCents(request.amount) + refundedCents + pendingLinkedCents > toCents(linkedPayment.amount)) {
          throw new Error('ERR_OVER_REFUND_REJECTED');
        }
      }
      this.db.prepare(
        'INSERT INTO refund_requests (id, status, idempotency_key, json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(request.id, request.status, request.idempotencyKey, JSON.stringify(request), request.requestedAt, request.requestedAt);
      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: request.requestedAt,
        actor: request.requestedByName,
        actorRole: request.requestedByRole,
        deviceId: 'server-api',
        entityType: 'refund_request',
        entityId: request.id,
        action: 'create',
        summary: `Refund request submitted for invoice ${invoice.invoiceNumber}: ${request.amount} ${request.currency} via ${request.refundChannel}`,
        result: 'Success',
      });
      return request;
    });
  }

  public rejectRefundRequestAtomic(params: {
    id: string;
    actor: AuthUser;
    reason: string;
    at: string;
  }): RefundRequest | null {
    return this.inTransaction(() => {
      const current = this.getRefundRequest(params.id);
      if (!current) return null;
      if (current.status !== 'pending') throw new Error('ERR_REFUND_REQUEST_NOT_PENDING');
      if (!['owner', 'doctor'].includes(params.actor.role)) throw new Error('ERR_REFUND_APPROVAL_REQUIRES_DOCTOR');
      if (current.requestedByUserId === params.actor.id) throw new Error('ERR_REFUND_SELF_APPROVAL_FORBIDDEN');
      if (!params.reason.trim()) throw new Error('ERR_REFUND_REJECTION_REASON_REQUIRED');
      const updated: RefundRequest = {
        ...current,
        status: 'rejected',
        reviewedByUserId: params.actor.id,
        reviewedByName: params.actor.displayName,
        reviewedAt: params.at,
        rejectionReason: sanitizeLogString(params.reason),
      };
      this.db.prepare('UPDATE refund_requests SET status = ?, json = ?, updated_at = ? WHERE id = ?')
        .run(updated.status, JSON.stringify(updated), params.at, updated.id);
      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: params.at,
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: 'server-api',
        entityType: 'refund_request',
        entityId: updated.id,
        action: 'status_change',
        summary: `Refund request rejected: ${updated.rejectionReason}`,
        result: 'Success',
      });
      return updated;
    });
  }

  // Atomic Refund Settlement (Option A: Cash Refund, Option B: InstaPay Refund)
  public issueRefundAtomic(params: {
    actor: AuthUser;
    deviceId: string;
    invoiceId: string;
    patientId: string;
    amount: number;
    refundChannel: RefundChannel;
    notes: string;
    idempotencyKey: string;
    linkedPaymentId?: string;
    refundRequestId?: string;
    approvedBy?: AuthUser;
    proofAttachment?: {
      id: string;
      fileName: string;
      mimeType: string;
      dataUrl: string;
      fileSize: string;
    };
    date?: string;
    timestamp?: string;
  }): {
    duplicate: boolean;
    transaction: PaymentTransaction;
    invoice: Invoice;
    updatedCustody: CashCustodyAccount | null;
    attachment: MedicalAttachmentRecord | null;
  } {
    return this.inTransaction(() => {
      const existingIdem = this.db
        .prepare('SELECT response_json FROM idempotency_records WHERE idempotency_key = ?')
        .get(params.idempotencyKey) as { response_json: string } | undefined;
      if (existingIdem) {
        const parsed = JSON.parse(existingIdem.response_json) as {
          transaction: PaymentTransaction;
          invoice: Invoice;
          updatedCustody: CashCustodyAccount | null;
          attachment: MedicalAttachmentRecord | null;
        };
        return { duplicate: true, ...parsed };
      }

      let refundRequest: RefundRequest | null = null;
      if (params.refundRequestId) {
        refundRequest = this.getRefundRequest(params.refundRequestId);
        if (!refundRequest || refundRequest.status !== 'pending') throw new Error('ERR_REFUND_REQUEST_NOT_PENDING');
        if (refundRequest.requestedByUserId !== params.actor.id) throw new Error('ERR_REFUND_REQUEST_ACTOR_MISMATCH');
        if (!params.approvedBy || !['owner', 'doctor'].includes(params.approvedBy.role)) {
          throw new Error('ERR_REFUND_APPROVAL_REQUIRES_DOCTOR');
        }
        if (params.approvedBy.id === refundRequest.requestedByUserId) {
          throw new Error('ERR_REFUND_SELF_APPROVAL_FORBIDDEN');
        }
        if (
          refundRequest.invoiceId !== params.invoiceId ||
          refundRequest.patientId !== params.patientId ||
          toCents(refundRequest.amount) !== toCents(params.amount) ||
          refundRequest.refundChannel !== params.refundChannel
        ) {
          throw new Error('ERR_REFUND_REQUEST_PAYLOAD_MISMATCH');
        }
      }
      if (params.refundChannel !== 'Cash' && params.refundChannel !== 'InstaPay') {
        throw new Error('ERR_INVALID_REFUND_CHANNEL');
      }

      const invRow = this.db
        .prepare('SELECT json FROM invoices WHERE id = ?')
        .get(params.invoiceId) as { json: string } | undefined;
      if (!invRow) {
        throw new Error('ERR_INVOICE_NOT_FOUND');
      }
      const invoice = JSON.parse(invRow.json) as Invoice;
      if (params.patientId && params.patientId !== invoice.patientId) {
        throw new Error('ERR_INVOICE_PATIENT_MISMATCH');
      }
      const refundCents = toCents(params.amount);
      const paidCents = toCents(invoice.paidAmount);

      if (refundCents <= 0) {
        throw new Error('ERR_INVALID_REFUND_AMOUNT');
      }
      if (paidCents <= 0 || refundCents > paidCents) {
        throw new Error('ERR_OVER_REFUND_REJECTED');
      }

      if (params.refundChannel === 'InstaPay' && !params.proofAttachment?.dataUrl) {
        throw new Error('ERR_INSTAPAY_PROOF_REQUIRED');
      }

      const originalPayments = (
        this.db
          .prepare('SELECT json FROM payments WHERE invoice_id = ? ORDER BY created_at DESC')
          .all(invoice.id) as Array<{ json: string }>
      )
        .map((r) => JSON.parse(r.json) as PaymentTransaction)
        .filter((t) => t.type === 'Payment');

      if (originalPayments.length === 0) {
        throw new Error('ERR_REFUND_ORIGINAL_PAYMENT_NOT_FOUND');
      }
      const linkedPayment = params.linkedPaymentId
        ? originalPayments.find((payment) => payment.id === params.linkedPaymentId)
        : originalPayments[0];
      if (!linkedPayment) {
        throw new Error('ERR_LINKED_PAYMENT_NOT_FOUND');
      }
      const alreadyRefundedAgainstPayment = (
        this.db.prepare('SELECT json FROM payments WHERE invoice_id = ?').all(invoice.id) as Array<{ json: string }>
      )
        .map(row => JSON.parse(row.json) as PaymentTransaction)
        .filter(transaction => transaction.type === 'Refund' && transaction.linkedPaymentId === linkedPayment.id)
        .reduce((sum, transaction) => sum + toCents(transaction.amount), 0);
      if (refundCents + alreadyRefundedAgainstPayment > toCents(linkedPayment.amount)) {
        throw new Error('ERR_OVER_REFUND_REJECTED');
      }

      const invoiceCurrency: CurrencyCode = resolveInvoiceCurrency(invoice);
      if (!params.actor.employeeId) throw new Error('ERR_EMPLOYEE_LINK_REQUIRED');
      const actorEmployeeId = params.actor.employeeId;
      let updatedCustody: CashCustodyAccount | null = null;

      if (params.refundChannel === 'Cash') {
        const custRows = this.db
          .prepare('SELECT json FROM cash_custody_accounts')
          .all() as Array<{ json: string }>;
        const accounts = custRows.map((r) => JSON.parse(r.json) as CashCustodyAccount);
        const drawer = accounts.find(
          (a) =>
            a.employeeId === actorEmployeeId &&
            a.status === 'Open' &&
            (a.currency ?? 'EGP') === invoiceCurrency
        );
        if (!drawer) {
          throw new Error('ERR_NO_OPEN_CUSTODY_DRAWER');
        }
        const expectedCents =
          toCents(drawer.openingBalance) +
          toCents(drawer.cashCollections) +
          toCents(drawer.cashReceivedFromHandover ?? 0) -
          toCents(drawer.cashRefunds ?? 0) -
          toCents(drawer.cashDepositedToBank ?? 0) -
          toCents(drawer.cashOtherOutflows ?? 0) -
          toCents(drawer.cashHandedOver);

        if (refundCents > expectedCents) {
          throw new Error('ERR_INSUFFICIENT_CUSTODY_CASH');
        }
        updatedCustody = {
          ...drawer,
          cashRefunds: fromCents(toCents(drawer.cashRefunds ?? 0) + refundCents),
        };
        this.db
          .prepare('INSERT OR REPLACE INTO cash_custody_accounts (id, json, updated_at) VALUES (?, ?, ?)')
          .run(updatedCustody.id, JSON.stringify(updatedCustody), new Date().toISOString());
      }

      const txDate = params.date ?? TODAY_DATE;
      const now = new Date().toISOString();
      const linkedRefunds = (
        this.db
          .prepare('SELECT json FROM payments WHERE invoice_id = ?')
          .all(invoice.id) as Array<{ json: string }>
      )
        .map((row) => JSON.parse(row.json) as PaymentTransaction)
        .filter((transaction) => transaction.type === 'Refund' && transaction.linkedPaymentId === linkedPayment.id);
      const refundReceiptBase = `RF${linkedPayment.receiptNumber}`;
      const refundReceipt = linkedRefunds.length === 0
        ? refundReceiptBase
        : `${refundReceiptBase}-${String(linkedRefunds.length + 1).padStart(2, '0')}`;
      const txId = `tx-${crypto.randomUUID()}`;

      let attachment: MedicalAttachmentRecord | null = null;
      if (params.refundChannel === 'InstaPay' && params.proofAttachment) {
        attachment = {
          id: params.proofAttachment.id || `att-${crypto.randomUUID()}`,
          patientId: params.patientId || invoice.patientId,
          title: `InstaPay Refund Proof — ${refundReceipt}`,
          category: 'InstaPay Refund Proof',
          uploadedAt: txDate,
          fileSize: params.proofAttachment.fileSize,
          notes: `Evidence uploaded by ${params.actor.displayName} for invoice ${invoice.invoiceNumber} (${fromCents(refundCents).toFixed(2)} ${invoiceCurrency})`,
          mimeType: params.proofAttachment.mimeType,
          dataUrl: params.proofAttachment.dataUrl,
          invoiceId: invoice.id,
          paymentTransactionId: txId,
          uploadedByEmployeeId: actorEmployeeId,
        };
        this.db
          .prepare(
            'INSERT INTO medical_attachments (id, patient_id, json, created_at) VALUES (?, ?, ?, ?)'
          )
          .run(attachment.id, attachment.patientId, JSON.stringify(attachment), now);
      }

      const newTx: PaymentTransaction = {
        id: txId,
        receiptNumber: refundReceipt,
        originalReceiptNumber: linkedPayment.receiptNumber,
        processedAt: now,
        invoiceId: invoice.id,
        patientId: params.patientId || invoice.patientId,
        amount: fromCents(refundCents),
        currency: invoiceCurrency,
        method: params.refundChannel === 'Cash' ? 'Cash' : 'Bank Transfer',
        type: 'Refund',
        date: txDate,
        timestamp: params.timestamp ?? new Date().toTimeString().slice(0, 5),
        collectedByEmployeeId: actorEmployeeId,
        authorizedByEmployeeId: params.approvedBy?.id ?? params.actor.id,
        authorizedByName: params.approvedBy?.displayName ?? params.actor.displayName,
        refundRequestId: refundRequest?.id,
        approvedByUserId: params.approvedBy?.id,
        approvedByName: params.approvedBy?.displayName,
        approvedAt: params.approvedBy ? now : undefined,
        refundChannel: params.refundChannel,
        originalPaymentMethod: linkedPayment?.method,
        linkedPaymentId: linkedPayment?.id,
        refundProofAttachmentId: attachment?.id,
        proofFileName: params.proofAttachment?.fileName,
        notes: sanitizeLogString(params.notes),
        idempotencyKey: params.idempotencyKey,
      };

      const nextPaidCents = Math.max(0, paidCents - refundCents);
      const nextInvoice: Invoice = {
        ...invoice,
        paidAmount: fromCents(nextPaidCents),
        status: nextPaidCents === 0 ? 'Refunded' : 'Partial',
      };

      this.db
        .prepare(
          'INSERT INTO payments (id, receipt_number, invoice_id, idempotency_key, json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .run(
          newTx.id,
          newTx.receiptNumber,
          newTx.invoiceId,
          params.idempotencyKey,
          JSON.stringify(newTx),
          now
        );
      this.db
        .prepare('INSERT OR REPLACE INTO invoices (id, invoice_number, json, updated_at) VALUES (?, ?, ?, ?)')
        .run(nextInvoice.id, nextInvoice.invoiceNumber, JSON.stringify(nextInvoice), now);

      const auditEntry: AuditLogEntry = {
        id: `aud-${crypto.randomUUID()}`,
        timestamp: now,
        actor: params.approvedBy?.displayName ?? params.actor.displayName,
        actorRole: params.approvedBy?.role ?? params.actor.role,
        deviceId: params.deviceId,
        entityType: 'payment',
        entityId: newTx.id,
        action: 'refund',
        summary: `Issued ${params.refundChannel} refund ${newTx.currency ?? 'EGP'} ${fromCents(refundCents).toFixed(2)} (${refundReceipt}) against ${invoice.invoiceNumber}${params.approvedBy ? `; requested by ${params.actor.displayName}, approved by ${params.approvedBy.displayName}` : ''}`,
        beforeValue: `paid=${invoice.paidAmount.toFixed(2)} status=${invoice.status}`,
        afterValue: `paid=${nextInvoice.paidAmount.toFixed(2)} status=${nextInvoice.status}`,
        result: 'Success',
      };
      this.appendAuditLog(auditEntry);

      if (refundRequest && params.approvedBy) {
        const processedRequest: RefundRequest = {
          ...refundRequest,
          status: 'processed',
          reviewedByUserId: params.approvedBy.id,
          reviewedByName: params.approvedBy.displayName,
          reviewedAt: now,
          processedTransactionId: newTx.id,
        };
        this.db.prepare('UPDATE refund_requests SET status = ?, json = ?, updated_at = ? WHERE id = ?')
          .run(processedRequest.status, JSON.stringify(processedRequest), now, processedRequest.id);
        this.appendAuditLog({
          id: `aud-${crypto.randomUUID()}`,
          timestamp: now,
          actor: params.approvedBy.displayName,
          actorRole: params.approvedBy.role,
          deviceId: params.deviceId,
          entityType: 'refund_request',
          entityId: processedRequest.id,
          action: 'status_change',
          summary: `Approved and issued refund request ${processedRequest.id} as ${refundReceipt}`,
          result: 'Success',
        });
      }

      const resultPayload = {
        transaction: newTx,
        invoice: nextInvoice,
        updatedCustody,
        attachment,
      };
      this.db
        .prepare(
          'INSERT INTO idempotency_records (idempotency_key, operation_id, entity_type, response_json, created_at) VALUES (?, ?, ?, ?, ?)'
        )
        .run(
          params.idempotencyKey,
          newTx.id,
          'refund',
          JSON.stringify(resultPayload),
          now
        );

      return { duplicate: false, ...resultPayload };
    });
  }

  public recordHandoverAtomic(params: {
    actor: AuthUser;
    deviceId: string;
    handover: CashHandover;
    idempotencyKey: string;
  }): {
    duplicate: boolean;
    handover: CashHandover;
    updatedAccounts: CashCustodyAccount[];
  } {
    return this.inTransaction(() => {
      const existing = this.db
        .prepare('SELECT response_json FROM idempotency_records WHERE idempotency_key = ?')
        .get(params.idempotencyKey) as { response_json: string } | undefined;
      if (existing) {
        return {
          duplicate: true,
          ...(JSON.parse(existing.response_json) as {
            handover: CashHandover;
            updatedAccounts: CashCustodyAccount[];
          }),
        };
      }

      if (
        params.actor.role !== 'owner' &&
        params.actor.role !== 'admin' &&
        (!params.actor.employeeId ||
          params.handover.fromEmployeeId !== params.actor.employeeId)
      ) {
        throw new Error('ERR_FORBIDDEN_DRAWER_OWNERSHIP');
      }
      if (params.handover.fromEmployeeId === params.handover.toEmployeeId) {
        throw new Error('ERR_INVALID_SELF_HANDOVER');
      }

      const targetCurrency: CurrencyCode =
        params.handover.currency ??
        this.getClinicSettings().activeCurrency ??
        'EGP';
      const custRows = this.db
        .prepare('SELECT json FROM cash_custody_accounts')
        .all() as Array<{ json: string }>;
      const accounts = custRows.map((r) => JSON.parse(r.json) as CashCustodyAccount);
      const fromDrawer = accounts.find(
        (a) =>
          a.employeeId === params.handover.fromEmployeeId &&
          a.status === 'Open' &&
          (a.currency ?? 'EGP') === targetCurrency
      );
      if (!fromDrawer) {
        throw new Error('ERR_SOURCE_DRAWER_CLOSED_OR_MISSING');
      }

      const fromExpectedCents =
        toCents(fromDrawer.openingBalance) +
        toCents(fromDrawer.cashCollections) +
        toCents(fromDrawer.cashReceivedFromHandover ?? 0) -
        toCents(fromDrawer.cashRefunds ?? 0) -
        toCents(fromDrawer.cashDepositedToBank ?? 0) -
        toCents(fromDrawer.cashOtherOutflows ?? 0) -
        toCents(fromDrawer.cashHandedOver);

      const handoverCents = toCents(params.handover.actualAmount);
      if (handoverCents <= 0 || handoverCents > fromExpectedCents) {
        throw new Error('ERR_HANDOVER_EXCEEDS_DRAWER_CASH');
      }

      const now = new Date().toISOString();
      const updatedFrom: CashCustodyAccount = {
        ...fromDrawer,
        cashHandedOver: fromCents(toCents(fromDrawer.cashHandedOver) + handoverCents),
      };
      this.db
        .prepare('INSERT OR REPLACE INTO cash_custody_accounts (id, json, updated_at) VALUES (?, ?, ?)')
        .run(updatedFrom.id, JSON.stringify(updatedFrom), now);

      const updatedAccounts: CashCustodyAccount[] = [updatedFrom];
      const toDrawer = accounts.find(
        (a) =>
          a.employeeId === params.handover.toEmployeeId &&
          a.status === 'Open' &&
          (a.currency ?? 'EGP') === targetCurrency
      );
      // A doctor may receive the secretary's cash settlement without having
      // an operational shift drawer. Create a separate recipient custody
      // ledger instead of forcing the doctor to open a cashier drawer.
      const updatedTo: CashCustodyAccount = toDrawer
        ? {
            ...toDrawer,
            cashReceivedFromHandover: fromCents(
              toCents(toDrawer.cashReceivedFromHandover ?? 0) + handoverCents
            ),
          }
        : {
            id: `cust-recipient-${params.handover.toEmployeeId}-${crypto.randomUUID().slice(0, 8)}`,
            employeeId: params.handover.toEmployeeId,
            employeeName: params.handover.toEmployeeName,
            role: 'Doctor custody recipient',
            date: new Date().toISOString().slice(0, 10),
            currency: targetCurrency,
            openingBalance: 0,
            cashCollections: 0,
            cashRefunds: 0,
            cashReceivedFromHandover: fromCents(handoverCents),
            cashDepositedToBank: 0,
            cashOtherOutflows: 0,
            cashHandedOver: 0,
            actualCountedCash: null,
            status: 'Open',
          };
      this.db
        .prepare('INSERT OR REPLACE INTO cash_custody_accounts (id, json, updated_at) VALUES (?, ?, ?)')
        .run(updatedTo.id, JSON.stringify(updatedTo), now);
      updatedAccounts.push(updatedTo);

      this.db
        .prepare(
          'INSERT INTO cash_handovers (id, idempotency_key, json, created_at) VALUES (?, ?, ?, ?)'
        )
        .run(
          params.handover.id,
          params.idempotencyKey,
          JSON.stringify(params.handover),
          now
        );

      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: now,
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'cash_handover',
        entityId: params.handover.id,
        action: 'handover',
        summary: `Cash handover ${targetCurrency} ${params.handover.actualAmount.toFixed(2)} from ${params.handover.fromEmployeeName} to ${params.handover.toEmployeeName}`,
        result: 'Success',
      });

      const payload = { handover: params.handover, updatedAccounts };
      this.db
        .prepare(
          'INSERT INTO idempotency_records (idempotency_key, operation_id, entity_type, response_json, created_at) VALUES (?, ?, ?, ?, ?)'
        )
        .run(
          params.idempotencyKey,
          params.handover.id,
          'cash_handover',
          JSON.stringify(payload),
          now
        );

      return { duplicate: false, ...payload };
    });
  }

  public closeCustodyAtomic(params: {
    actor: AuthUser;
    deviceId: string;
    accountId: string;
    actualCountedCash: number;
  }): CashCustodyAccount {
    return this.inTransaction(() => {
      const row = this.db
        .prepare('SELECT json FROM cash_custody_accounts WHERE id = ?')
        .get(params.accountId) as { json: string } | undefined;
      if (!row) throw new Error('ERR_CUSTODY_ACCOUNT_NOT_FOUND');
      const existing = JSON.parse(row.json) as CashCustodyAccount;
      if (existing.status === 'Closed') {
        throw new Error('ERR_CUSTODY_ALREADY_CLOSED');
      }

      const closedAt = new Date().toTimeString().slice(0, 5);
      const nextAcc: CashCustodyAccount = {
        ...existing,
        actualCountedCash: fromCents(toCents(params.actualCountedCash)),
        status: 'Closed',
        closedAt,
      };
      const now = new Date().toISOString();
      this.db
        .prepare('INSERT OR REPLACE INTO cash_custody_accounts (id, json, updated_at) VALUES (?, ?, ?)')
        .run(nextAcc.id, JSON.stringify(nextAcc), now);

      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: now,
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'cash_custody',
        entityId: nextAcc.id,
        action: 'close',
        summary: `Closed cash custody drawer for ${nextAcc.employeeName} (${nextAcc.currency ?? 'EGP'} ${nextAcc.actualCountedCash?.toFixed(2)})`,
        beforeValue: 'status=Open',
        afterValue: `status=Closed counted=${nextAcc.actualCountedCash?.toFixed(2)}`,
        result: 'Success',
      });

      return nextAcc;
    });
  }

  public upsertPatient(params: {
    actor: AuthUser;
    deviceId: string;
    patient: Patient;
  }): Patient {
    const now = new Date().toISOString();
    const existing = this.db
      .prepare('SELECT id FROM patients WHERE id = ?')
      .get(params.patient.id) as { id: string } | undefined;

    this.db
      .prepare('INSERT OR REPLACE INTO patients (id, json, updated_at) VALUES (?, ?, ?)')
      .run(params.patient.id, JSON.stringify(params.patient), now);

    this.appendAuditLog({
      id: `aud-${crypto.randomUUID()}`,
      timestamp: now,
      actor: params.actor.displayName,
      actorRole: params.actor.role,
      deviceId: params.deviceId,
      entityType: 'patient',
      entityId: params.patient.id,
      action: existing ? 'update' : 'create',
      summary: existing
        ? `Updated patient chart for ${params.patient.name} (${params.patient.patientCode})`
        : `Registered new patient ${params.patient.name} (${params.patient.patientCode})`,
      result: 'Success',
    });

    return params.patient;
  }

  public saveTreatmentPlanWithVersionAtomic(params: {
    actor: AuthUser;
    deviceId: string;
    plan: Omit<TreatmentPlan, 'currentVersion'> & { currentVersion?: number };
    changeSummary: string;
  }): { plan: TreatmentPlan; version: TreatmentPlanVersion } {
    return this.inTransaction(() => {
      const now = new Date().toISOString();
      const existingRow = this.db
        .prepare('SELECT json FROM treatment_plans WHERE id = ?')
        .get(params.plan.id) as { json: string } | undefined;

      const existingPlan = existingRow
        ? (JSON.parse(existingRow.json) as TreatmentPlan)
        : null;

      if (existingPlan && !params.changeSummary.trim()) {
        throw new Error('ERR_CHANGE_SUMMARY_REQUIRED');
      }

      const existingVersions = this.db
        .prepare('SELECT version FROM treatment_plan_versions WHERE plan_id = ? ORDER BY version DESC LIMIT 1')
        .get(params.plan.id) as { version: number } | undefined;

      const nextVersionNumber = existingPlan
        ? Math.max(existingPlan.currentVersion ?? 1, existingVersions?.version ?? 1) + 1
        : 1;

      const nextPlan: TreatmentPlan = {
        ...params.plan,
        frequency: params.plan.frequency ?? '3x weekly',
        plannedInterventions:
          params.plan.plannedInterventions ?? 'Manual therapy & therapeutic exercise',
        currentVersion: nextVersionNumber,
      };

      const versionRecord: TreatmentPlanVersion = {
        id: `pv-${nextPlan.id}-v${nextVersionNumber}-${crypto.randomUUID().slice(0, 6)}`,
        planId: nextPlan.id,
        patientId: nextPlan.patientId,
        version: nextVersionNumber,
        title: nextPlan.title,
        diagnosis: nextPlan.diagnosis,
        packageName: nextPlan.packageName,
        totalSessions: nextPlan.totalSessions,
        frequency: nextPlan.frequency ?? '3x weekly',
        goals: nextPlan.goals,
        plannedInterventions:
          nextPlan.plannedInterventions ?? 'Manual therapy & therapeutic exercise',
        status: nextPlan.status,
        changeSummary:
          params.changeSummary.trim() || 'Initial treatment plan baseline',
        updatedBy: params.actor.displayName,
        updatedAt: now,
      };

      this.db
        .prepare('INSERT OR REPLACE INTO treatment_plans (id, json, updated_at) VALUES (?, ?, ?)')
        .run(nextPlan.id, JSON.stringify(nextPlan), now);

      this.db
        .prepare(
          'INSERT INTO treatment_plan_versions (id, plan_id, patient_id, version, json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .run(
          versionRecord.id,
          versionRecord.planId,
          versionRecord.patientId,
          versionRecord.version,
          JSON.stringify(versionRecord),
          now
        );

      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: now,
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'treatment_plan_version',
        entityId: versionRecord.id,
        action: existingPlan ? 'update' : 'create',
        summary: `Saved treatment plan "${nextPlan.title}" v${nextVersionNumber}: ${sanitizeLogString(versionRecord.changeSummary)}`,
        beforeValue: existingPlan
          ? `v${existingPlan.currentVersion ?? 1}: ${existingPlan.title} (${existingPlan.totalSessions} sessions)`
          : undefined,
        afterValue: `v${nextVersionNumber}: ${nextPlan.title} (${nextPlan.totalSessions} sessions)`,
        result: 'Success',
      });

      return { plan: nextPlan, version: versionRecord };
    });
  }

  public listPaymentMethods(): PaymentMethodConfig[] {
    return this.readAllJson<PaymentMethodConfig>('payment_methods').sort(
      (a, b) => a.sortOrder - b.sortOrder
    );
  }

  public savePaymentMethod(params: {
    actor: AuthUser;
    deviceId: string;
    method: Partial<PaymentMethodConfig> & { code: string; nameEn: string; nameAr: string };
  }): PaymentMethodConfig {
    const now = new Date().toISOString();
    const code = params.method.code.trim();
    if (!code || !params.method.nameEn.trim() || !params.method.nameAr.trim()) {
      throw new Error('ERR_INVALID_PAYMENT_METHOD');
    }

    const existing = params.method.id
      ? (this.db
          .prepare('SELECT json FROM payment_methods WHERE id = ?')
          .get(params.method.id) as { json: string } | undefined)
      : undefined;
    const prev = existing ? (JSON.parse(existing.json) as PaymentMethodConfig) : null;

    if (!prev) {
      const codeDup = this.db
        .prepare('SELECT id FROM payment_methods WHERE LOWER(code) = LOWER(?)')
        .get(code) as { id: string } | undefined;
      if (codeDup) {
        throw new Error('ERR_PAYMENT_METHOD_DUPLICATE');
      }
    }

    const all = this.listPaymentMethods();
    const next: PaymentMethodConfig = {
      id: prev?.id ?? params.method.id ?? `pm-${crypto.randomUUID().slice(0, 8)}`,
      code: prev?.isSystem ? prev.code : code,
      nameEn: params.method.nameEn.trim(),
      nameAr: params.method.nameAr.trim(),
      isCash: prev?.code === 'Cash' ? true : Boolean(params.method.isCash),
      isActive: params.method.isActive ?? prev?.isActive ?? true,
      isSystem: prev?.isSystem ?? false,
      sortOrder: params.method.sortOrder ?? prev?.sortOrder ?? all.length + 1,
      createdAt: prev?.createdAt ?? now,
      updatedAt: now,
    };

    this.db
      .prepare('INSERT OR REPLACE INTO payment_methods (id, code, json, updated_at) VALUES (?, ?, ?, ?)')
      .run(next.id, next.code, JSON.stringify(next), now);

    this.appendAuditLog({
      id: `aud-${crypto.randomUUID()}`,
      timestamp: now,
      actor: params.actor.displayName,
      actorRole: params.actor.role,
      deviceId: params.deviceId,
      entityType: 'payment_method',
      entityId: next.id,
      action: prev ? 'update' : 'create',
      summary: `${prev ? 'Updated' : 'Created'} payment method "${next.nameEn}" (${next.code})`,
      result: 'Success',
    });

    return next;
  }

  public togglePaymentMethod(params: {
    actor: AuthUser;
    deviceId: string;
    id: string;
    isActive: boolean;
  }): PaymentMethodConfig {
    const row = this.db
      .prepare('SELECT json FROM payment_methods WHERE id = ?')
      .get(params.id) as { json: string } | undefined;
    if (!row) throw new Error('ERR_PAYMENT_METHOD_NOT_FOUND');
    const prev = JSON.parse(row.json) as PaymentMethodConfig;
    if (prev.code === 'Cash' && !params.isActive) {
      throw new Error('ERR_CANNOT_DISABLE_CASH');
    }
    const now = new Date().toISOString();
    const next: PaymentMethodConfig = {
      ...prev,
      isActive: params.isActive,
      updatedAt: now,
    };
    this.db
      .prepare('INSERT OR REPLACE INTO payment_methods (id, code, json, updated_at) VALUES (?, ?, ?, ?)')
      .run(next.id, next.code, JSON.stringify(next), now);
    this.appendAuditLog({
      id: `aud-${crypto.randomUUID()}`,
      timestamp: now,
      actor: params.actor.displayName,
      actorRole: params.actor.role,
      deviceId: params.deviceId,
      entityType: 'payment_method',
      entityId: next.id,
      action: 'status_change',
      summary: `${params.isActive ? 'Enabled' : 'Disabled'} payment method "${next.nameEn}"`,
      beforeValue: String(prev.isActive),
      afterValue: String(next.isActive),
      result: 'Success',
    });
    return next;
  }

  public deletePaymentMethod(params: {
    actor: AuthUser;
    deviceId: string;
    id: string;
  }): void {
    const row = this.db
      .prepare('SELECT json FROM payment_methods WHERE id = ?')
      .get(params.id) as { json: string } | undefined;
    if (!row) throw new Error('ERR_PAYMENT_METHOD_NOT_FOUND');
    const existing = JSON.parse(row.json) as PaymentMethodConfig;
    if (existing.isSystem || existing.code === 'Cash') {
      throw new Error('ERR_CANNOT_DELETE_SYSTEM_METHOD');
    }
    this.db.prepare('DELETE FROM payment_methods WHERE id = ?').run(params.id);
    this.appendAuditLog({
      id: `aud-${crypto.randomUUID()}`,
      timestamp: new Date().toISOString(),
      actor: params.actor.displayName,
      actorRole: params.actor.role,
      deviceId: params.deviceId,
      entityType: 'payment_method',
      entityId: params.id,
      action: 'delete',
      summary: `Removed custom payment method "${existing.nameEn}" (${existing.code})`,
      result: 'Success',
    });
  }

  public applyInvoiceDiscountAtomic(params: {
    actor: AuthUser;
    deviceId: string;
    invoiceId: string;
    discountType: 'fixed' | 'percent';
    discountValue: number;
    reason: string;
  }): Invoice {
    return this.inTransaction(() => {
      const row = this.db
        .prepare('SELECT json FROM invoices WHERE id = ?')
        .get(params.invoiceId) as { json: string } | undefined;
      if (!row) throw new Error('ERR_INVOICE_NOT_FOUND');
      const invoice = JSON.parse(row.json) as Invoice;
      if (invoice.status === 'Refunded') {
        throw new Error('ERR_INVOICE_REFUNDED');
      }

      const settings = this.getClinicSettings();
      const policy = settings.discountPolicy;
      if (policy && !policy.allowCashierDiscount && params.actor.role !== 'owner') {
        throw new Error('ERR_FORBIDDEN_DISCOUNT_DISABLED');
      }
      if (policy?.requireReason && !params.reason.trim()) {
        throw new Error('ERR_DISCOUNT_REASON_REQUIRED');
      }

      const val = Number(params.discountValue);
      if (!Number.isFinite(val) || val < 0) {
        throw new Error('ERR_INVALID_DISCOUNT_VALUE');
      }

      if (params.actor.role !== 'owner' && policy) {
        if (params.discountType === 'percent' && val > policy.maxPercentDiscount) {
          throw new Error('ERR_DISCOUNT_EXCEEDS_POLICY');
        }
        if (params.discountType === 'fixed' && val > policy.maxFixedDiscountEgp) {
          throw new Error('ERR_DISCOUNT_EXCEEDS_POLICY');
        }
      }

      const subtotal = invoice.subtotalAmount ?? invoice.totalAmount;
      const { discountAmount, finalTotal } = computeInvoiceDiscount({
        subtotal,
        discountType: params.discountType,
        discountValue: val,
      });

      if (toCents(finalTotal) < toCents(invoice.paidAmount)) {
        throw new Error('ERR_DISCOUNT_BELOW_PAID_AMOUNT');
      }

      const now = new Date().toISOString();
      const nextPaidCents = toCents(invoice.paidAmount);
      const nextTotalCents = toCents(finalTotal);
      const nextStatus: Invoice['status'] =
        nextPaidCents >= nextTotalCents && nextTotalCents > 0
          ? 'Paid'
          : nextPaidCents > 0
            ? 'Partial'
            : 'Unpaid';

      const updated: Invoice = {
        ...invoice,
        subtotalAmount: subtotal,
        discountType: discountAmount > 0 ? params.discountType : undefined,
        discountValue: discountAmount > 0 ? val : 0,
        discountAmount,
        discountReason: sanitizeLogString(params.reason.trim()),
        discountAppliedBy: params.actor.displayName,
        discountAppliedAt: now,
        totalAmount: finalTotal,
        status: nextStatus,
      };

      this.db
        .prepare('INSERT OR REPLACE INTO invoices (id, invoice_number, json, updated_at) VALUES (?, ?, ?, ?)')
        .run(updated.id, updated.invoiceNumber, JSON.stringify(updated), now);

      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: now,
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'invoice',
        entityId: updated.id,
        action: 'discount',
        summary: `Applied ${params.discountType === 'percent' ? `${val}%` : `${discountAmount.toFixed(2)} ${updated.currency ?? 'EGP'}`} discount on ${updated.invoiceNumber}: ${sanitizeLogString(params.reason)}`,
        beforeValue: `total=${invoice.totalAmount.toFixed(2)}`,
        afterValue: `subtotal=${subtotal.toFixed(2)} discount=${discountAmount.toFixed(2)} total=${finalTotal.toFixed(2)}`,
        result: 'Success',
      });

      return updated;
    });
  }

  public recordSplitPaymentAtomic(params: {
    actor: AuthUser;
    deviceId: string;
    invoiceId: string;
    patientId: string;
    allocations: PaymentAllocation[];
    notes: string;
    idempotencyKey: string;
    date?: string;
    timestamp?: string;
  }): {
    duplicate: boolean;
    transaction: PaymentTransaction;
    invoice: Invoice;
    updatedCustody: CashCustodyAccount | null;
  } {
    return this.inTransaction(() => {
      const existingIdem = this.db
        .prepare('SELECT response_json FROM idempotency_records WHERE idempotency_key = ?')
        .get(params.idempotencyKey) as { response_json: string } | undefined;
      if (existingIdem) {
        const parsed = JSON.parse(existingIdem.response_json) as {
          transaction: PaymentTransaction;
          invoice: Invoice;
          updatedCustody: CashCustodyAccount | null;
        };
        return { duplicate: true, ...parsed };
      }

      const invRow = this.db
        .prepare('SELECT json FROM invoices WHERE id = ?')
        .get(params.invoiceId) as { json: string } | undefined;
      if (!invRow) throw new Error('ERR_INVOICE_NOT_FOUND');
      const invoice = JSON.parse(invRow.json) as Invoice;
      if (params.patientId && params.patientId !== invoice.patientId) {
        throw new Error('ERR_INVOICE_PATIENT_MISMATCH');
      }
      if (invoice.status === 'Refunded') {
        throw new Error('ERR_INVOICE_REFUNDED');
      }

      if (!Array.isArray(params.allocations) || params.allocations.length === 0) {
        throw new Error('ERR_INVALID_PAYMENT_AMOUNT');
      }

      const allConfiguredMethods = this.listPaymentMethods();
      const allMethodByCode = new Map(
        allConfiguredMethods.map((m) => [m.code.toLowerCase(), m])
      );

      const normalizedAllocations: PaymentAllocation[] = [];
      let totalCents = 0;
      for (const rawAlloc of params.allocations) {
        const cents = toCents(rawAlloc.amount);
        if (cents <= 0) {
          throw new Error('ERR_INVALID_PAYMENT_AMOUNT');
        }
        const cfg = allMethodByCode.get(String(rawAlloc.methodCode ?? '').toLowerCase());
        if (!cfg) {
          throw new Error('ERR_INVALID_PAYMENT_METHOD');
        }
        if (!cfg.isActive) {
          throw new Error('ERR_PAYMENT_METHOD_INACTIVE');
        }
        const isCash = cfg.isCash;
        normalizedAllocations.push({
          methodCode: cfg ? cfg.code : rawAlloc.methodCode,
          methodNameEn: cfg ? cfg.nameEn : rawAlloc.methodNameEn || rawAlloc.methodCode,
          methodNameAr: cfg ? cfg.nameAr : rawAlloc.methodNameAr || rawAlloc.methodCode,
          isCash,
          amount: fromCents(cents),
          reference: rawAlloc.reference ? sanitizeLogString(rawAlloc.reference) : undefined,
        });
        totalCents += cents;
      }

      const remainingCents = toCents(invoice.totalAmount) - toCents(invoice.paidAmount);
      if (totalCents <= 0) throw new Error('ERR_INVALID_PAYMENT_AMOUNT');
      if (totalCents > remainingCents) throw new Error('ERR_OVERPAYMENT_REJECTED');

      const invoiceCurrency: CurrencyCode = resolveInvoiceCurrency(invoice);
      const cashDelta = computeCustodyDeltaFromAllocations(normalizedAllocations);
      const cashCents = toCents(cashDelta);

      if (!params.actor.employeeId) throw new Error('ERR_EMPLOYEE_LINK_REQUIRED');
      const collectorEmployeeId = params.actor.employeeId;
      let updatedCustody: CashCustodyAccount | null = null;
      if (cashCents > 0) {
        const custRows = this.db
          .prepare('SELECT json FROM cash_custody_accounts')
          .all() as Array<{ json: string }>;
        const accounts = custRows.map((r) => JSON.parse(r.json) as CashCustodyAccount);
        const drawer = accounts.find(
          (a) =>
            a.employeeId === collectorEmployeeId &&
            a.status === 'Open' &&
            (a.currency ?? 'EGP') === invoiceCurrency
        );
        if (!drawer) {
          throw new Error('ERR_NO_OPEN_CUSTODY_DRAWER');
        }
        updatedCustody = {
          ...drawer,
          cashCollections: fromCents(toCents(drawer.cashCollections) + cashCents),
        };
        this.db
          .prepare('INSERT OR REPLACE INTO cash_custody_accounts (id, json, updated_at) VALUES (?, ?, ?)')
          .run(updatedCustody.id, JSON.stringify(updatedCustody), new Date().toISOString());
      }

      const txDate = params.date ?? TODAY_DATE;
      const receiptNumber = this.nextSequenceNumber('RCP', txDate);
      const txId = `tx-${crypto.randomUUID()}`;
      const displayMethod: PaymentMethod | string =
        normalizedAllocations.length > 1
          ? 'Split'
          : (normalizedAllocations[0].methodCode as PaymentMethod);

      const newTx: PaymentTransaction = {
        id: txId,
        receiptNumber,
        invoiceId: invoice.id,
        patientId: params.patientId || invoice.patientId,
        amount: fromCents(totalCents),
        currency: invoiceCurrency,
        method: displayMethod,
        allocations: normalizedAllocations,
        type: 'Payment',
        date: txDate,
        timestamp: params.timestamp ?? new Date().toTimeString().slice(0, 5),
        collectedByEmployeeId: collectorEmployeeId,
        authorizedByEmployeeId: params.actor.id,
        authorizedByName: params.actor.displayName,
        reprintCount: 0,
        notes: sanitizeLogString(params.notes),
        idempotencyKey: params.idempotencyKey,
      };

      const nextPaidCents = toCents(invoice.paidAmount) + totalCents;
      const nextInvoice: Invoice = {
        ...invoice,
        paidAmount: fromCents(nextPaidCents),
        status:
          nextPaidCents >= toCents(invoice.totalAmount)
            ? 'Paid'
            : nextPaidCents > 0
              ? 'Partial'
              : 'Unpaid',
      };

      const now = new Date().toISOString();
      this.db
        .prepare(
          'INSERT INTO payments (id, receipt_number, invoice_id, idempotency_key, json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .run(
          newTx.id,
          newTx.receiptNumber,
          newTx.invoiceId,
          params.idempotencyKey,
          JSON.stringify(newTx),
          now
        );
      this.db
        .prepare('INSERT OR REPLACE INTO invoices (id, invoice_number, json, updated_at) VALUES (?, ?, ?, ?)')
        .run(nextInvoice.id, nextInvoice.invoiceNumber, JSON.stringify(nextInvoice), now);

      const splitDesc = normalizedAllocations
        .map((a) => `${a.methodNameEn} ${a.amount.toFixed(2)}`)
        .join(' + ');

      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: now,
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'payment',
        entityId: newTx.id,
        action: 'payment',
        summary: `Collected ${displayMethod} payment ${fromCents(totalCents).toFixed(2)} ${invoiceCurrency} (${splitDesc}) [${receiptNumber}]`,
        beforeValue: `paid=${invoice.paidAmount.toFixed(2)} status=${invoice.status}`,
        afterValue: `paid=${nextInvoice.paidAmount.toFixed(2)} status=${nextInvoice.status} cashDelta=${cashDelta.toFixed(2)}`,
        result: 'Success',
      });

      const resultPayload = {
        transaction: newTx,
        invoice: nextInvoice,
        updatedCustody,
      };
      this.db
        .prepare(
          'INSERT INTO idempotency_records (idempotency_key, operation_id, entity_type, response_json, created_at) VALUES (?, ?, ?, ?, ?)'
        )
        .run(
          params.idempotencyKey,
          newTx.id,
          'payment',
          JSON.stringify(resultPayload),
          now
        );

      return { duplicate: false, ...resultPayload };
    });
  }

  public recordReceiptReprintAtomic(params: {
    actor: AuthUser;
    deviceId: string;
    txId: string;
  }): PaymentTransaction {
    return this.inTransaction(() => {
      const row = this.db
        .prepare('SELECT json FROM payments WHERE id = ?')
        .get(params.txId) as { json: string } | undefined;
      if (!row) throw new Error('ERR_PAYMENT_NOT_FOUND');
      const tx = JSON.parse(row.json) as PaymentTransaction;
      const now = new Date().toISOString();
      const updated: PaymentTransaction = {
        ...tx,
        reprintCount: (tx.reprintCount ?? 0) + 1,
        lastReprintedAt: now,
        lastReprintedBy: params.actor.displayName,
      };

      this.db
        .prepare('UPDATE payments SET json = ? WHERE id = ?')
        .run(JSON.stringify(updated), updated.id);

      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: now,
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'receipt_reprint',
        entityId: updated.id,
        action: 'reprint',
        summary: `Logged thermal receipt reprint #${updated.reprintCount} for ${updated.receiptNumber}`,
        beforeValue: `reprintCount=${tx.reprintCount ?? 0}`,
        afterValue: `reprintCount=${updated.reprintCount}`,
        result: 'Success',
      });

      return updated;
    });
  }

  public generateEscPosPayload(params: {
    actor: AuthUser;
    deviceId: string;
    txId?: string;
    isTest?: boolean;
  }): {
    simulated: boolean;
    printerModel: string;
    paperWidthMm: number;
    openCashDrawerCommand: boolean;
    cutCommand: boolean;
    hexPreview: string;
    textPreview: string;
    timestamp: string;
    settings?: ClinicSettings;
  } {
    const settings = this.getClinicSettings();
    const printer = settings.printerConfig ?? INITIAL_SETTINGS.printerConfig!;
    const now = new Date().toISOString();

    let lines: string[] = [
      'AL-SHIFA PHYSIOTHERAPY CENTER',
      'XPRINTER XP-D200N (80mm SIM BRIDGE)',
      '----------------------------------------',
    ];

    if (params.txId) {
      const row = this.db
        .prepare('SELECT json FROM payments WHERE id = ?')
        .get(params.txId) as { json: string } | undefined;
      if (row) {
        const tx = JSON.parse(row.json) as PaymentTransaction;
        lines.push(`Receipt : ${tx.receiptNumber}`);
        lines.push(`Date    : ${tx.date} ${tx.timestamp}`);
        lines.push(`Method  : ${tx.method}`);
        lines.push(`Total   : ${tx.amount.toFixed(2)} ${tx.currency ?? 'EGP'}`);
      }
    } else {
      lines.push(`Bridge Self-Test : ${now.slice(0, 19).replace('T', ' ')}`);
      lines.push(`Operator         : ${params.actor.displayName}`);
      lines.push(`Drawer Kick Pin2 : ${printer.autoOpenCashDrawer ? 'ESC p 0 25 250' : 'Disabled'}`);
      lines.push(`Auto Paper Cut   : ${printer.autoCutPaper ? 'GS V 66 0' : 'Disabled'}`);
    }
    lines.push('----------------------------------------');

    const escInit = [0x1b, 0x40]; // ESC @
    const escCenter = [0x1b, 0x61, 0x01]; // ESC a 1
    const escLeft = [0x1b, 0x61, 0x00]; // ESC a 0
    const bodyBytes = Array.from(Buffer.from(lines.join('\n') + '\n\n', 'utf8'));
    const drawerBytes = printer.autoOpenCashDrawer ? [0x1b, 0x70, 0x00, 0x19, 0xfa] : [];
    const cutBytes = printer.autoCutPaper ? [0x1d, 0x56, 0x42, 0x00] : [];
    const allBytes = [...escInit, ...escCenter, ...escLeft, ...bodyBytes, ...drawerBytes, ...cutBytes];
    const hexPreview = allBytes
      .slice(0, 64)
      .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
      .join(' ');

    let updatedSettings: ClinicSettings | undefined;
    if (params.isTest) {
      updatedSettings = {
        ...settings,
        printerConfig: {
          ...printer,
          lastTestedAt: now,
        },
        updatedAt: now,
        updatedBy: params.actor.displayName,
      };
      this.saveClinicSettings(updatedSettings);
    }

    this.appendAuditLog({
      id: `aud-${crypto.randomUUID()}`,
      timestamp: now,
      actor: params.actor.displayName,
      actorRole: params.actor.role,
      deviceId: params.deviceId,
      entityType: 'printer',
      entityId: params.txId ?? 'xp-d200n-test',
      action: 'printer_test',
      summary: params.isTest
        ? `Executed simulated ESC/POS test payload for ${printer.model}`
        : `Generated simulated ESC/POS payload for receipt ${params.txId}`,
      result: 'Success',
    });

    return {
      simulated: true,
      printerModel: printer.model,
      paperWidthMm: printer.paperWidthMm,
      openCashDrawerCommand: printer.autoOpenCashDrawer,
      cutCommand: printer.autoCutPaper,
      hexPreview,
      textPreview: lines.join('\n'),
      timestamp: now,
      settings: updatedSettings,
    };
  }

  private checkAppointmentConflict(
    candidate: Appointment,
    incomingDeviceId: string
  ): SyncConflictDetails | null {
    if (candidate.status === 'cancelled') return null;
    const rows = this.db
      .prepare('SELECT id, device_id, json FROM appointments')
      .all() as Array<{ id: string; device_id: string; json: string }>;
    const candStart = candidate.startHour;
    const candEnd = candStart + candidate.durationMinutes / 60;

    for (const row of rows) {
      const other = JSON.parse(row.json) as Appointment;
      if (other.id === candidate.id) continue;
      if (other.status === 'cancelled') continue;
      if (other.date !== candidate.date) continue;

      const exStart = other.startHour;
      const exEnd = exStart + other.durationMinutes / 60;
      if (!(candStart < exEnd && candEnd > exStart)) continue;

      const roomClash =
        candidate.visitType !== 'Home Visit' &&
        other.visitType !== 'Home Visit' &&
        candidate.room === other.room;
      const therapistClash = candidate.therapistId === other.therapistId;

      if (roomClash || therapistClash) {
        const deviceHint =
          row.device_id && row.device_id !== incomingDeviceId
            ? ` (booked by device ${row.device_id.slice(0, 8)})`
            : '';
        return {
          reason: roomClash
            ? `${candidate.room} already occupied at this time${deviceHint}`
            : `Therapist already booked at this time${deviceHint}`,
          conflictingAppointment: other,
          detectedAt: new Date().toISOString(),
        };
      }
    }
    return null;
  }

  public pushSyncOperations(params: {
    actor: AuthUser;
    deviceId: string;
    operations: PendingSyncOperation[];
  }): Array<{
    operationId: string;
    status: 'synced' | 'duplicate-ignored' | 'conflict' | 'rejected';
    conflict?: SyncConflictDetails;
    error?: string;
  }> {
    const results: Array<{
      operationId: string;
      status: 'synced' | 'duplicate-ignored' | 'conflict' | 'rejected';
      conflict?: SyncConflictDetails;
      error?: string;
    }> = [];

    const now = new Date().toISOString();

    for (const op of params.operations) {
      if (!op || !op.operationId) continue;

      // Security-critical entities cannot be mutated via generic sync push
      if (op.entityType === 'payment_method' || op.entityType === 'user') {
        results.push({
          operationId: op.operationId,
          status: 'rejected',
          error: 'ERR_FORBIDDEN_SYNC_ENTITY',
        });
        continue;
      }

      // RBAC check per entity type
      const isFinancialOp =
        op.entityType === 'invoice' ||
        op.entityType === 'payment' ||
        op.entityType === 'cash_custody' ||
        op.entityType === 'cash_handover';
      const isClinicalOrFrontDeskOp =
        op.entityType === 'patient' ||
        op.entityType === 'appointment' ||
        op.entityType === 'treatment_plan' ||
        op.entityType === 'treatment_plan_version' ||
        op.entityType === 'treatment_session' ||
        op.entityType === 'medical_attachment' ||
        op.entityType === 'body_annotation';

      if (isFinancialOp && params.actor.role === 'therapist') {
        results.push({
          operationId: op.operationId,
          status: 'rejected',
          error: 'ERR_FORBIDDEN_ROLE',
        });
        continue;
      }
      if (isClinicalOrFrontDeskOp && params.actor.role === 'cashier') {
        results.push({
          operationId: op.operationId,
          status: 'rejected',
          error: 'ERR_FORBIDDEN_ROLE',
        });
        continue;
      }
      if (
        op.entityType === 'clinic_settings' &&
        params.actor.role !== 'owner' &&
        params.actor.role !== 'admin'
      ) {
        results.push({
          operationId: op.operationId,
          status: 'rejected',
          error: 'ERR_FORBIDDEN_ROLE',
        });
        continue;
      }

      // Refunds are Owner/Admin-only even when the actor can collect payments.
      if (
        op.entityType === 'payment' &&
        params.actor.role === 'cashier' &&
        (op.payload as { transaction?: { type?: string } } | null)?.transaction?.type === 'Refund'
      ) {
        results.push({
          operationId: op.operationId,
          status: 'rejected',
          error: 'ERR_FORBIDDEN_ROLE',
        });
        continue;
      }

      // Cashiers may manage their own open drawer, but cannot close a drawer via generic sync.
      if (
        op.entityType === 'cash_custody' &&
        params.actor.role === 'cashier' &&
        (op.payload as { account?: { status?: string } } | null)?.account?.status === 'Closed'
      ) {
        results.push({
          operationId: op.operationId,
          status: 'rejected',
          error: 'ERR_FORBIDDEN_ROLE',
        });
        continue;
      }

      // Front-desk staff may only open a drawer assigned to their own employee account.
      if (
        op.entityType === 'cash_custody' &&
        (params.actor.role === 'cashier' || params.actor.role === 'receptionist') &&
        op.operationType === 'create'
      ) {
        const requestedEmployeeId =
          (op.payload as { account?: { employeeId?: string } } | null)?.account?.employeeId;
        if (!params.actor.employeeId || requestedEmployeeId !== params.actor.employeeId) {
          results.push({
            operationId: op.operationId,
            status: 'rejected',
            error: 'ERR_FORBIDDEN_DRAWER_OWNERSHIP',
          });
          continue;
        }
      }

      // Offline operations must be bound to the authenticated account.
      // Missing ownership metadata is rejected as well: otherwise a client could
      // replay an unowned legacy operation under a different user's session.
      if (!op.actorUserId || op.actorUserId !== params.actor.id) {
        results.push({
          operationId: op.operationId,
          status: 'rejected',
          error: 'ERR_SYNC_ORIGIN_MISMATCH',
        });
        continue;
      }

      const existingIdem = op.idempotencyKey
        ? (this.db
            .prepare('SELECT idempotency_key FROM idempotency_records WHERE idempotency_key = ?')
            .get(op.idempotencyKey) as { idempotency_key: string } | undefined)
        : undefined;

      const existingOp = this.db
        .prepare('SELECT idempotency_key FROM idempotency_records WHERE operation_id = ?')
        .get(op.operationId) as { idempotency_key: string } | undefined;

      if (existingIdem || existingOp) {
        results.push({
          operationId: op.operationId,
          status: 'duplicate-ignored',
        });
        continue;
      }

      // Build fresh lookup maps per op so same-batch dependent creates (patient -> appointment -> session) work cleanly
      const getPatientsMap = () =>
        new Map(this.readAllJson<Patient>('patients').map((p) => [p.id, p]));
      const getPlansMap = () =>
        new Map(this.readAllJson<TreatmentPlan>('treatment_plans').map((pl) => [pl.id, pl]));

      try {
        if (op.entityType === 'patient') {
          const payload = op.payload as { patient?: Patient } | Patient;
          const incoming =
            payload && typeof payload === 'object' && 'patient' in payload && payload.patient
              ? payload.patient
              : (payload as Patient);
          if (!incoming?.id) {
            throw new Error('ERR_INVALID_PATIENT');
          }
          const existing = this.getPatientById(incoming.id) ?? undefined;
          const merged = mergePatientUpdateForRole(existing, incoming, params.actor);
          if (!merged) {
            throw new Error('ERR_FORBIDDEN_PATIENT_ACCESS');
          }
          this.db
            .prepare('INSERT OR REPLACE INTO patients (id, json, updated_at) VALUES (?, ?, ?)')
            .run(merged.id, JSON.stringify(merged), now);
        } else if (op.entityType === 'treatment_plan') {
          const payload = op.payload as
            | { plan?: TreatmentPlan; changeSummary?: string }
            | TreatmentPlan;
          const plan =
            payload && typeof payload === 'object' && 'plan' in payload && payload.plan
              ? payload.plan
              : (payload as TreatmentPlan);
          const changeSummary =
            payload && typeof payload === 'object' && 'changeSummary' in payload && payload.changeSummary
              ? payload.changeSummary
              : 'Synced treatment plan update';
          if (!plan?.id) {
            throw new Error('ERR_INVALID_PLAN');
          }
          if (!canAccessPlan(plan, getPatientsMap(), params.actor)) {
            throw new Error('ERR_FORBIDDEN_CLINICAL_ACCESS');
          }
          this.saveTreatmentPlanWithVersionAtomic({
            actor: params.actor,
            deviceId: params.deviceId,
            plan,
            changeSummary,
          });
        } else if (op.entityType === 'treatment_plan_version') {
          const payload = op.payload as
            | { version?: TreatmentPlanVersion }
            | TreatmentPlanVersion;
          const ver =
            payload &&
            typeof payload === 'object' &&
            'version' in payload &&
            typeof payload.version === 'object' &&
            payload.version !== null
              ? payload.version
              : (payload as TreatmentPlanVersion);
          if (!ver?.id) {
            throw new Error('ERR_INVALID_PLAN_VERSION');
          }
          if (!canAccessPlanVersion(ver, getPlansMap(), getPatientsMap(), params.actor)) {
            throw new Error('ERR_FORBIDDEN_CLINICAL_ACCESS');
          }
          this.db
            .prepare(
              'INSERT OR IGNORE INTO treatment_plan_versions (id, plan_id, patient_id, version, json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
            )
            .run(ver.id, ver.planId, ver.patientId, ver.version, JSON.stringify(ver), now);
        } else if (op.entityType === 'appointment') {
          const payload = op.payload as
            | { appointment?: Appointment; forceOverride?: boolean }
            | Appointment;
          const appt =
            payload && typeof payload === 'object' && 'appointment' in payload && payload.appointment
              ? payload.appointment
              : (payload as Appointment);
          const requestedOverride = Boolean(
            payload && typeof payload === 'object' && 'forceOverride' in payload && payload.forceOverride
          );
          const canOverride = params.actor.role === 'owner' || params.actor.role === 'admin';
          if (requestedOverride && !canOverride && params.actor.role !== 'receptionist') {
            results.push({
              operationId: op.operationId,
              status: 'rejected',
              error: 'ERR_FORBIDDEN_CONFLICT_OVERRIDE',
            });
            continue;
          }
          if (appt?.id) {
            const patientsMap = getPatientsMap();
            if (
              params.actor.role === 'therapist' &&
              !canAccessPatientId(appt.patientId, patientsMap, params.actor)
            ) {
              throw new Error('ERR_FORBIDDEN_PATIENT_ACCESS');
            }
            const forceOverride = canOverride && requestedOverride;
            const conflict = forceOverride
              ? null
              : this.checkAppointmentConflict(appt, params.deviceId);
            if (conflict) {
              results.push({
                operationId: op.operationId,
                status: 'conflict',
                conflict,
              });
              continue;
            }
            this.db
              .prepare(
                'INSERT OR REPLACE INTO appointments (id, device_id, json, updated_at) VALUES (?, ?, ?, ?)'
              )
              .run(appt.id, params.deviceId, JSON.stringify(appt), now);
          }
        } else if (op.entityType === 'treatment_session') {
          const payload = op.payload as
            | { session?: TreatmentSession }
            | TreatmentSession;
          const sess =
            payload && typeof payload === 'object' && 'session' in payload && payload.session
              ? payload.session
              : (payload as TreatmentSession);
          if (!sess?.id) {
            throw new Error('ERR_INVALID_SESSION');
          }
          const patientsMap = getPatientsMap();
          if (!canAccessSession(sess, patientsMap, params.actor)) {
            throw new Error('ERR_FORBIDDEN_CLINICAL_ACCESS');
          }
          if (sess.appointmentId) {
            const apptRow = this.db
              .prepare('SELECT json FROM appointments WHERE id = ?')
              .get(sess.appointmentId) as { json: string } | undefined;
            if (apptRow) {
              const linkedAppt = JSON.parse(apptRow.json) as Appointment;
              if (linkedAppt.patientId !== sess.patientId) {
                throw new Error('ERR_SESSION_APPOINTMENT_MISMATCH');
              }
            }
          }
          this.db
            .prepare(
              'INSERT OR REPLACE INTO treatment_sessions (id, json, updated_at) VALUES (?, ?, ?)'
            )
            .run(sess.id, JSON.stringify(sess), now);
        } else if (op.entityType === 'medical_attachment') {
          const payload = op.payload as
            | { attachment?: MedicalAttachmentRecord }
            | MedicalAttachmentRecord;
          const att =
            payload && typeof payload === 'object' && 'attachment' in payload && payload.attachment
              ? payload.attachment
              : (payload as MedicalAttachmentRecord);
          if (!att?.id) {
            throw new Error('ERR_INVALID_ATTACHMENT');
          }
          if (!canAccessAttachment(att, getPatientsMap(), params.actor)) {
            throw new Error('ERR_FORBIDDEN_CLINICAL_ACCESS');
          }
          this.db
            .prepare(
              'INSERT OR REPLACE INTO medical_attachments (id, patient_id, json, created_at) VALUES (?, ?, ?, ?)'
            )
            .run(att.id, att.patientId, JSON.stringify(att), now);
        } else if (op.entityType === 'body_annotation') {
          const payload = op.payload as
            | { annotation?: BodyAnnotationRecord }
            | BodyAnnotationRecord;
          const ann =
            payload && typeof payload === 'object' && 'annotation' in payload && payload.annotation
              ? payload.annotation
              : (payload as BodyAnnotationRecord);
          if (!ann?.id) {
            throw new Error('ERR_INVALID_ANNOTATION');
          }
          if (!canAccessBodyAnnotation(ann, getPatientsMap(), params.actor)) {
            throw new Error('ERR_FORBIDDEN_CLINICAL_ACCESS');
          }
          this.db
            .prepare(
              'INSERT OR REPLACE INTO body_annotations (id, patient_id, session_id, json, created_at) VALUES (?, ?, ?, ?, ?)'
            )
            .run(ann.id, ann.patientId, ann.sessionId ?? null, JSON.stringify(ann), now);
        } else if (op.entityType === 'invoice') {
          const payload = op.payload as { invoice?: Invoice } | Invoice;
          const inv =
            payload && typeof payload === 'object' && 'invoice' in payload && payload.invoice
              ? payload.invoice
              : (payload as Invoice);
          if (inv?.id) {
            const existingRow = this.db
              .prepare('SELECT json FROM invoices WHERE id = ?')
              .get(inv.id) as { json: string } | undefined;
            if (existingRow && op.operationType === 'update' && (inv.discountType || (inv.discountValue ?? 0) > 0)) {
              this.applyInvoiceDiscountAtomic({
                actor: params.actor,
                deviceId: params.deviceId,
                invoiceId: inv.id,
                discountType: inv.discountType === 'percent' ? 'percent' : 'fixed',
                discountValue: Number(inv.discountValue ?? inv.discountAmount ?? 0),
                reason: String(inv.discountReason ?? ''),
              });
            } else {
              this.db
                .prepare(
                  'INSERT OR IGNORE INTO invoices (id, invoice_number, json, updated_at) VALUES (?, ?, ?, ?)'
                )
                .run(inv.id, inv.invoiceNumber, JSON.stringify(inv), now);
            }
          }
        } else if (op.entityType === 'payment') {
          const settings = this.getClinicSettings();
          if (!canUserCollectPayments(params.actor, settings)) {
            results.push({
              operationId: op.operationId,
              status: 'rejected',
              error: 'ERR_FORBIDDEN_PAYMENT_PERMISSION',
            });
            continue;
          }
          const payload = op.payload as
            | {
                transaction?: PaymentTransaction;
                proofAttachment?: {
                  id: string;
                  fileName: string;
                  mimeType: string;
                  dataUrl: string;
                  fileSize: string;
                };
              }
            | PaymentTransaction;
          const tx =
            payload && typeof payload === 'object' && 'transaction' in payload && payload.transaction
              ? payload.transaction
              : (payload as PaymentTransaction);
          if (tx?.id) {
            if (tx.type === 'Refund') {
              if (params.actor.role === 'cashier') {
                results.push({
                  operationId: op.operationId,
                  status: 'rejected',
                  error: 'ERR_FORBIDDEN_ROLE',
                });
                continue;
              }
              this.issueRefundAtomic({
                actor: params.actor,
                deviceId: params.deviceId,
                invoiceId: tx.invoiceId,
                patientId: tx.patientId,
                amount: tx.amount,
                refundChannel: (tx.refundChannel ?? 'Cash') as RefundChannel,
                notes: tx.notes,
                idempotencyKey: op.idempotencyKey || tx.idempotencyKey || tx.id,
                linkedPaymentId: tx.linkedPaymentId,
                proofAttachment:
                  payload && typeof payload === 'object' && 'proofAttachment' in payload
                    ? payload.proofAttachment
                    : undefined,
                date: tx.date,
                timestamp: tx.timestamp,
              });
            } else if (tx.allocations && tx.allocations.length > 0) {
              this.recordSplitPaymentAtomic({
                actor: params.actor,
                deviceId: params.deviceId,
                invoiceId: tx.invoiceId,
                patientId: tx.patientId,
                allocations: tx.allocations,
                notes: tx.notes,
                idempotencyKey: op.idempotencyKey || tx.idempotencyKey || tx.id,
                date: tx.date,
                timestamp: tx.timestamp,
              });
            } else {
              this.recordPaymentAtomic({
                actor: params.actor,
                deviceId: params.deviceId,
                invoiceId: tx.invoiceId,
                patientId: tx.patientId,
                amount: tx.amount,
                method: tx.method as PaymentMethod,
                notes: tx.notes,
                idempotencyKey: op.idempotencyKey || tx.idempotencyKey || tx.id,
                clientTxId: tx.id,
                date: tx.date,
                timestamp: tx.timestamp,
              });
            }
          }
        } else if (op.entityType === 'collection_request') {
          const payload = op.payload as {
            request?: CollectionRequest;
            paymentTransactionId?: string;
            sessionId?: string;
            amountDue?: number;
            note?: string;
          };
          if (op.operationType === 'create') {
            this.createCollectionRequestAtomic({
              actor: params.actor,
              deviceId: params.deviceId,
              sessionId: payload?.sessionId || payload?.request?.sessionId || '',
              amountDue: payload?.amountDue ?? payload?.request?.amountDue,
              note: payload?.note ?? payload?.request?.note,
            });
          } else if (
            payload?.request?.status === 'fulfilled' ||
            payload?.paymentTransactionId !== undefined
          ) {
            const targetId = payload?.request?.id || op.entityId;
            const txId =
              payload?.paymentTransactionId ?? payload?.request?.linkedPaymentId;
            this.fulfilCollectionRequestAtomic({
              actor: params.actor,
              deviceId: params.deviceId,
              requestId: targetId,
              paymentTransactionId: txId,
            });
          } else if (payload?.request?.status === 'cancelled') {
            this.cancelCollectionRequestAtomic({
              actor: params.actor,
              deviceId: params.deviceId,
              requestId: payload.request.id || op.entityId,
            });
          }
        } else if (op.entityType === 'cash_handover') {
          const payload = op.payload as { handover?: CashHandover };
          if (payload?.handover?.id) {
            this.recordHandoverAtomic({
              actor: params.actor,
              deviceId: params.deviceId,
              handover: payload.handover,
              idempotencyKey: op.idempotencyKey || `handover:${payload.handover.id}`,
            });
          }
        } else if (op.entityType === 'cash_custody') {
          const payload = op.payload as { account?: CashCustodyAccount };
          if (
            op.operationType === 'create' &&
            payload?.account?.id &&
            payload.account.status === 'Open'
          ) {
            const normalizedCurrency: CurrencyCode = payload.account.currency ?? 'EGP';
            const normalizedAccount: CashCustodyAccount = {
              ...payload.account,
              currency: normalizedCurrency,
              cashRefunds: payload.account.cashRefunds ?? 0,
              cashReceivedFromHandover: payload.account.cashReceivedFromHandover ?? 0,
              cashDepositedToBank: payload.account.cashDepositedToBank ?? 0,
              cashOtherOutflows: payload.account.cashOtherOutflows ?? 0,
              actualCountedCash: payload.account.actualCountedCash ?? null,
            };
            this.db
              .prepare(
                'INSERT OR IGNORE INTO cash_custody_accounts (id, json, updated_at) VALUES (?, ?, ?)'
              )
              .run(normalizedAccount.id, JSON.stringify(normalizedAccount), now);
            this.appendAuditLog({
              id: `aud-${crypto.randomUUID()}`,
              timestamp: now,
              actor: params.actor.displayName,
              actorRole: params.actor.role,
              deviceId: params.deviceId,
              entityType: 'cash_custody',
              entityId: normalizedAccount.id,
              action: 'create',
              summary: `Opened ${normalizedCurrency} cash custody drawer (${normalizedAccount.openingBalance.toFixed(2)} ${normalizedCurrency}) via offline replay`,
              result: 'Success',
            });
          } else if (
            payload?.account?.id &&
            payload.account.status === 'Closed' &&
            payload.account.actualCountedCash !== null
          ) {
            if (params.actor.role !== 'owner' && params.actor.role !== 'admin') {
              results.push({
                operationId: op.operationId,
                status: 'rejected',
                error: 'ERR_FORBIDDEN_ROLE',
              });
              continue;
            }
            this.closeCustodyAtomic({
              actor: params.actor,
              deviceId: params.deviceId,
              accountId: payload.account.id,
              actualCountedCash: payload.account.actualCountedCash,
            });
          }
        } else if (op.entityType === 'clinic_settings') {
          const payload = op.payload as { settings?: ClinicSettings };
          if (payload?.settings) {
            const current = this.getClinicSettings();
            if (
              params.actor.role !== 'owner' &&
              (payload.settings.discountPolicy !== undefined ||
                payload.settings.paymentPermissions !== undefined ||
                (payload.settings.activeCurrency !== undefined &&
                  payload.settings.activeCurrency !== current.activeCurrency))
            ) {
              results.push({
                operationId: op.operationId,
                status: 'rejected',
                error: 'ERR_FORBIDDEN_OWNER_ONLY',
              });
              continue;
            }
            this.saveClinicSettings({
              ...current,
              ...payload.settings,
              id: 'clinic_default',
            });
          }
        }

        const key = op.idempotencyKey || op.operationId;
        this.db
          .prepare(
            'INSERT OR IGNORE INTO idempotency_records (idempotency_key, operation_id, entity_type, response_json, created_at) VALUES (?, ?, ?, ?, ?)'
          )
          .run(key, op.operationId, op.entityType, JSON.stringify({ status: 'synced' }), now);

        results.push({
          operationId: op.operationId,
          status: 'synced',
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'ERR_SYNC_FAILED';
        results.push({
          operationId: op.operationId,
          status: 'rejected',
          error: sanitizeLogString(msg),
        });
      }
    }

    return results;
  }

  public listPatientWeights(
    patientId: string,
    actor: Pick<AuthUser, 'id' | 'role' | 'therapistId'>
  ): WeightMeasurement[] {
    const patientRow = this.db
      .prepare('SELECT json FROM patients WHERE id = ?')
      .get(patientId) as { json: string } | undefined;
    if (!patientRow) {
      throw new Error('ERR_PATIENT_NOT_FOUND');
    }
    const patient = JSON.parse(patientRow.json) as Patient;
    if (!canReadClinicalRecord(patient, actor)) {
      throw new Error('ERR_FORBIDDEN_PATIENT_SCOPE');
    }
    const rows = this.db
      .prepare(
        'SELECT json FROM patient_weight_measurements WHERE patient_id = ? ORDER BY recorded_date DESC, recorded_at DESC'
      )
      .all(patientId) as Array<{ json: string }>;
    return rows.map((r) => JSON.parse(r.json) as WeightMeasurement);
  }

  public recordWeightMeasurementAtomic(params: {
    actor: Pick<AuthUser, 'id' | 'displayName' | 'role' | 'therapistId'>;
    deviceId: string;
    patientId: string;
    weightKg: number;
    recordedDate: string;
    notes?: string;
  }): WeightMeasurement {
    const patientRow = this.db
      .prepare('SELECT json FROM patients WHERE id = ?')
      .get(params.patientId) as { json: string } | undefined;
    if (!patientRow) {
      throw new Error('ERR_PATIENT_NOT_FOUND');
    }
    const patient = JSON.parse(patientRow.json) as Patient;
    if (!canReadClinicalRecord(patient, params.actor)) {
      throw new Error('ERR_FORBIDDEN_PATIENT_SCOPE');
    }

    const validation = validateWeightInput(params.weightKg, params.recordedDate);
    if (!validation.valid || validation.normalizedKg === undefined) {
      throw new Error('ERR_INVALID_WEIGHT');
    }

    const now = new Date().toISOString();
    const trimmedNotes = (params.notes ?? '').trim().slice(0, 500) || undefined;
    const measurement: WeightMeasurement = {
      id: `wt-${crypto.randomUUID().slice(0, 12)}`,
      patientId: params.patientId,
      weightKg: validation.normalizedKg,
      recordedDate: params.recordedDate.trim(),
      recordedAt: now,
      recordedByUserId: params.actor.id,
      recordedByName: params.actor.displayName,
      ...(trimmedNotes ? { notes: trimmedNotes } : {}),
    };

    this.inTransaction(() => {
      this.db
        .prepare(
          `INSERT INTO patient_weight_measurements
           (id, patient_id, weight_kg, recorded_date, recorded_at, recorded_by_user_id, recorded_by_name, json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          measurement.id,
          measurement.patientId,
          measurement.weightKg,
          measurement.recordedDate,
          measurement.recordedAt,
          measurement.recordedByUserId,
          measurement.recordedByName,
          JSON.stringify(measurement),
          now,
          now
        );

      this.appendAuditLog({
        id: `aud-${crypto.randomUUID().slice(0, 12)}`,
        timestamp: now,
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'weight_measurement',
        entityId: measurement.id,
        action: 'create',
        summary: `Recorded weight measurement for patient ${patient.patientCode} (${measurement.recordedDate})`,
        afterValue: `${measurement.weightKg} kg`,
        result: 'Success',
      });
    });

    return measurement;
  }

  public correctWeightMeasurementAtomic(params: {
    actor: Pick<AuthUser, 'id' | 'displayName' | 'role' | 'therapistId'>;
    deviceId: string;
    patientId: string;
    weightId: string;
    weightKg: number;
    recordedDate: string;
    reason: string;
    notes?: string;
  }): { corrected: WeightMeasurement; superseded: WeightMeasurement } {
    const reason = (params.reason ?? '').trim().slice(0, 300);
    if (reason.length < 3) {
      throw new Error('ERR_CORRECTION_REASON_REQUIRED');
    }

    const patientRow = this.db
      .prepare('SELECT json FROM patients WHERE id = ?')
      .get(params.patientId) as { json: string } | undefined;
    if (!patientRow) {
      throw new Error('ERR_PATIENT_NOT_FOUND');
    }
    const patient = JSON.parse(patientRow.json) as Patient;
    if (!canReadClinicalRecord(patient, params.actor)) {
      throw new Error('ERR_FORBIDDEN_PATIENT_SCOPE');
    }

    const existingRow = this.db
      .prepare(
        'SELECT json FROM patient_weight_measurements WHERE id = ? AND patient_id = ?'
      )
      .get(params.weightId, params.patientId) as { json: string } | undefined;
    if (!existingRow) {
      throw new Error('ERR_WEIGHT_NOT_FOUND');
    }
    const existing = JSON.parse(existingRow.json) as WeightMeasurement;
    if (existing.isSuperseded) {
      throw new Error('ERR_WEIGHT_ALREADY_SUPERSEDED');
    }

    const validation = validateWeightInput(params.weightKg, params.recordedDate);
    if (!validation.valid || validation.normalizedKg === undefined) {
      throw new Error('ERR_INVALID_WEIGHT');
    }

    const now = new Date().toISOString();
    const superseded: WeightMeasurement = {
      ...existing,
      isSuperseded: true,
      correctedByUserId: params.actor.id,
      correctedByName: params.actor.displayName,
      correctedAt: now,
      correctionReason: reason,
    };

    const trimmedNotes = (params.notes ?? '').trim().slice(0, 500) || undefined;
    const corrected: WeightMeasurement = {
      id: `wt-${crypto.randomUUID().slice(0, 12)}`,
      patientId: params.patientId,
      weightKg: validation.normalizedKg,
      recordedDate: params.recordedDate.trim(),
      recordedAt: now,
      recordedByUserId: params.actor.id,
      recordedByName: params.actor.displayName,
      ...(trimmedNotes ? { notes: trimmedNotes } : {}),
      correctedFromId: existing.id,
      correctionReason: reason,
      correctedByUserId: params.actor.id,
      correctedByName: params.actor.displayName,
      correctedAt: now,
    };

    this.inTransaction(() => {
      this.db
        .prepare(
          'UPDATE patient_weight_measurements SET json = ?, updated_at = ? WHERE id = ?'
        )
        .run(JSON.stringify(superseded), now, superseded.id);

      this.db
        .prepare(
          `INSERT INTO patient_weight_measurements
           (id, patient_id, weight_kg, recorded_date, recorded_at, recorded_by_user_id, recorded_by_name, json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          corrected.id,
          corrected.patientId,
          corrected.weightKg,
          corrected.recordedDate,
          corrected.recordedAt,
          corrected.recordedByUserId,
          corrected.recordedByName,
          JSON.stringify(corrected),
          now,
          now
        );

      this.appendAuditLog({
        id: `aud-${crypto.randomUUID().slice(0, 12)}`,
        timestamp: now,
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'weight_measurement',
        entityId: corrected.id,
        action: 'update',
        summary: `Corrected weight entry ${existing.id} for patient ${patient.patientCode} (${sanitizeLogString(reason)})`,
        beforeValue: `${existing.weightKg} kg (${existing.recordedDate})`,
        afterValue: `${corrected.weightKg} kg (${corrected.recordedDate})`,
        result: 'Success',
      });
    });

    return { corrected, superseded };
  }

  public saveSessionDocumentationAtomic(params: {
    actor: Pick<AuthUser, 'id' | 'displayName' | 'role' | 'therapistId'>;
    deviceId: string;
    sessionId: string;
    documentation: SessionDocumentationPayload;
  }): {
    session: TreatmentSession;
    appointment: Appointment | null;
    plan: TreatmentPlan | null;
  } {
    const sessionRow = this.db
      .prepare('SELECT json FROM treatment_sessions WHERE id = ?')
      .get(params.sessionId) as { json: string } | undefined;
    if (!sessionRow) {
      throw new Error('ERR_SESSION_NOT_FOUND');
    }
    const existing = JSON.parse(sessionRow.json) as TreatmentSession;

    const patientRow = this.db
      .prepare('SELECT json FROM patients WHERE id = ?')
      .get(existing.patientId) as { json: string } | undefined;
    const patient = patientRow ? (JSON.parse(patientRow.json) as Patient) : undefined;
    if (!canReadClinicalRecord(patient, params.actor)) {
      throw new Error('ERR_FORBIDDEN_PATIENT_SCOPE');
    }

    const doc = params.documentation;
    const before = Number(doc.painScoreBefore);
    if (!Number.isFinite(before) || before < 0 || before > 10) {
      throw new Error('ERR_INVALID_VAS_BEFORE');
    }
    if (
      doc.painScoreAfter !== undefined &&
      (!Number.isFinite(Number(doc.painScoreAfter)) ||
        Number(doc.painScoreAfter) < 0 ||
        Number(doc.painScoreAfter) > 10)
    ) {
      throw new Error('ERR_INVALID_VAS_AFTER');
    }

    const entries = sanitizeTreatmentEntries(doc.treatmentEntries ?? []);
    const treatmentDetails = deriveTreatmentDetailsSummary(
      entries,
      doc.treatmentDetails ?? ''
    );
    const completeRequested = doc.completeSession === true;

    if (completeRequested && !treatmentDetails && entries.length === 0) {
      throw new Error('ERR_TREATMENT_DETAILS_REQUIRED');
    }
    const exerciseFollowUpAt = doc.exerciseFollowUpAt?.trim();
    if (exerciseFollowUpAt && (exerciseFollowUpAt.length > 32 || !Number.isFinite(Date.parse(exerciseFollowUpAt)))) {
      throw new Error('ERR_INVALID_EXERCISE_FOLLOW_UP_AT');
    }

    const now = new Date().toISOString();
    const nowTime = now.slice(11, 16);
    const nextStatus: TreatmentSession['status'] = completeRequested
      ? 'completed'
      : existing.status;

    const updatedSession: TreatmentSession = {
      ...existing,
      status: nextStatus,
      endTime:
        nextStatus === 'completed' ? existing.endTime ?? nowTime : existing.endTime,
      painScoreBefore: Math.round(before),
      painScoreAfter:
        doc.painScoreAfter !== undefined ? Math.round(Number(doc.painScoreAfter)) : undefined,
      currentComplaint: doc.currentComplaint?.trim().slice(0, 1000) || undefined,
      initialObservations: doc.initialObservations?.trim().slice(0, 2000) || undefined,
      functionalLimitations: doc.functionalLimitations?.trim().slice(0, 1000) || undefined,
      treatmentEntries: entries,
      treatmentDetails: treatmentDetails.slice(0, 4000),
      therapistNotes: (doc.therapistNotes ?? '').trim().slice(0, 4000),
      patientTolerance: doc.patientTolerance,
      patientProgress: (doc.patientProgress ?? '').trim().slice(0, 2000),
      progressStatus: doc.progressStatus,
      progressNote: doc.progressNote?.trim().slice(0, 1500) || undefined,
      adverseResponse: doc.adverseResponse?.trim().slice(0, 1500) || undefined,
      responseObservations: doc.responseObservations?.trim().slice(0, 2000) || undefined,
      homeExercises: doc.homeExercises?.trim().slice(0, 2000) || undefined,
      exerciseFollowUpAt: exerciseFollowUpAt || undefined,
      exerciseFollowUpCompleted: Boolean(exerciseFollowUpAt && doc.exerciseFollowUpCompleted),
      followUpRecommendation: (doc.followUpRecommendation ?? '').trim().slice(0, 2000),
      nextSessionPlan: doc.nextSessionPlan?.trim().slice(0, 2000) || undefined,
      additionalRecommendations:
        doc.additionalRecommendations?.trim().slice(0, 2000) || undefined,
      documentationStatus: nextStatus === 'completed' ? 'finalized' : 'draft',
      documentedByUserId: params.actor.id,
      documentedBy: params.actor.displayName,
      documentedAt: now,
    };

    let updatedAppointment: Appointment | null = null;
    let updatedPlan: TreatmentPlan | null = null;

    this.inTransaction(() => {
      this.db
        .prepare(
          'INSERT OR REPLACE INTO treatment_sessions (id, json, updated_at) VALUES (?, ?, ?)'
        )
        .run(updatedSession.id, JSON.stringify(updatedSession), now);

      // Sync linked appointment status ONLY when completing session
      if (completeRequested && existing.status !== 'completed') {
        const allAppts = this.readAllJson<Appointment>('appointments');
        const linked = allAppts.find(
          (a) => a.id === updatedSession.appointmentId || a.sessionId === updatedSession.id
        );
        if (linked && linked.status !== 'completed') {
          updatedAppointment = { ...linked, status: 'completed' };
          this.db
            .prepare(
              'UPDATE appointments SET json = ?, updated_at = ? WHERE id = ?'
            )
            .run(JSON.stringify(updatedAppointment), now, updatedAppointment.id);
        }
      }

      // Sync treatment plan status when completing a session on an Active plan
      if (completeRequested && updatedSession.treatmentPlanId) {
        const planRow = this.db
          .prepare('SELECT json FROM treatment_plans WHERE id = ?')
          .get(updatedSession.treatmentPlanId) as { json: string } | undefined;
        if (planRow) {
          const plan = JSON.parse(planRow.json) as TreatmentPlan;
          const allSessions = this.readAllJson<TreatmentSession>('treatment_sessions');
          const completedCount = allSessions.filter(
            (s) => s.treatmentPlanId === plan.id && s.status === 'completed'
          ).length;
          if (plan.status === 'Active' && completedCount >= plan.totalSessions) {
            updatedPlan = { ...plan, status: 'Completed' };
            this.db
              .prepare(
                'INSERT OR REPLACE INTO treatment_plans (id, json, updated_at) VALUES (?, ?, ?)'
              )
              .run(updatedPlan.id, JSON.stringify(updatedPlan), now);
          } else {
            updatedPlan = plan;
          }
        }
      }

      this.appendAuditLog({
        id: `aud-${crypto.randomUUID().slice(0, 12)}`,
        timestamp: now,
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'treatment_session',
        entityId: updatedSession.id,
        action: completeRequested ? 'status_change' : 'update',
        summary: completeRequested
          ? `Documented and completed session ${updatedSession.id.slice(0, 12)} (${entries.length} treatment entry/entries)`
          : `Saved draft clinical documentation for session ${updatedSession.id.slice(0, 12)} (${entries.length} treatment entry/entries)`,
        beforeValue: existing.status,
        afterValue: updatedSession.status,
        result: 'Success',
      });
    });

    return {
      session: updatedSession,
      appointment: updatedAppointment,
      plan: updatedPlan,
    };
  }
}

export const clinicDb = new ClinicDatabase();
