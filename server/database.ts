import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type {
  Appointment,
  AuditLogEntry,
  BodyAnnotationRecord,
  CashCustodyAccount,
  CashHandover,
  ClinicSettings,
  CollectionRequest,
  CollectionRequestStatus,
  CurrencyCode,
  Invoice,
  MedicalAttachmentRecord,
  Patient,
  PaymentAllocation,
  PaymentMethod,
  PaymentMethodConfig,
  PaymentTransaction,
  PendingSyncOperation,
  RefundChannel,
  SyncConflictDetails,
  TechnicalIssue,
  Therapist,
  TreatmentPlan,
  TreatmentPlanVersion,
  TreatmentRoomRecord,
  TreatmentSession,
  UserRole,
  AuthUser,
  StaffUser,
} from '../src/types/clinic.ts';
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
  canCollectPayments,
  computeCustodyDeltaFromAllocations,
  computeInvoiceDiscount,
  LEGACY_INVOICE_CURRENCY,
  projectClinicSettingsForRole,
  requiresTherapistLink,
  resolveCustodyCurrency,
  resolveEmployeeId,
  resolveInvoiceCurrency,
} from '../src/utils/clinicLogic.ts';
import {
  getDemoAccountConfig,
  isDemoAccountIdentity,
  listDemoAccountPublicInfo,
  provisionDemoAccounts,
} from './demoAccounts.ts';
import {
  canAccessAttachment,
  canAccessBodyAnnotation,
  canAccessPatientId,
  canAccessPlan,
  canAccessPlanVersion,
  canAccessSession,
  canEditPatientAssignment,
  canReadPatient,
  canReadClinicalRecord,
  isClinicWideRole,
  mergePatientUpdateForRole,
  validateUserCreation,
  validateUserRoleChange,
  projectAppointmentForRole,
  projectPatientForRole,
  projectSessionForRole,
} from './authorization.ts';
import {
  canModifyUserPermissions,
  PERMISSION_ACTIONS,
  PERMISSION_MODULES,
  type PermissionAction,
  type PermissionOverrides,
} from '../src/utils/permissions.ts';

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
  permissions_json: string;
  must_change_password: number;
  password_changed_at: string | null;
}

const DB_PATH =
  process.env.CLINIC_DB_PATH ||
  path.resolve(process.cwd(), 'data', 'clinic-os.sqlite');

/**
 * Only these entity types have an explicit, authorized replay branch in
 * pushSyncOperations. Everything else — especially privileged configuration
 * such as payment_method, user, role or audit_log — must use its audited REST
 * endpoint and is rejected here instead of being silently marked synced.
 */
const SYNC_REPLAY_ENTITY_TYPES = new Set<PendingSyncOperation['entityType']>([
  'patient',
  'appointment',
  'treatment_plan',
  'treatment_plan_version',
  'treatment_session',
  'medical_attachment',
  'body_annotation',
  'invoice',
  'payment',
  'cash_custody',
  'cash_handover',
  'collection_request',
  'clinic_settings',
]);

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
  paymentPermissions: {
    adminPaymentCollectorUserIds: [],
  },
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
  updatedAt: new Date().toISOString(),
  updatedBy: 'Dr. Clara Chen',
};

export class ClinicDatabase {
  public readonly db: DatabaseSync;
  public readonly dbPath: string;
  public readonly demoAccountsEnabled: boolean;
  private readonly demoAccountConfig = getDemoAccountConfig();

  constructor(dbPath = DB_PATH, seedInitialData = true) {
    this.demoAccountsEnabled = this.demoAccountConfig.enabled;
    this.dbPath = dbPath;
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.initSchema();
    this.migrateLegacyTables();
    this.migrateUserRolesV4();
    if (seedInitialData) this.seedIfEmpty();
    this.ensureV3Migrations();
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
        role TEXT NOT NULL CHECK(role IN (
          'owner','admin','receptionist','therapist','hr','it_support',
          'doctor','doctor_assistant','accountant'
        )),
        display_name TEXT NOT NULL,
        employee_id TEXT,
        therapist_id TEXT,
        title TEXT NOT NULL,
        initials TEXT NOT NULL,
        avatar_url TEXT,
        permissions_json TEXT NOT NULL DEFAULT '{}',
        must_change_password INTEGER NOT NULL DEFAULT 0,
        password_changed_at TEXT
      );

      CREATE TABLE IF NOT EXISTS sessions (
        session_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      -- Server-side login throttling shared by every process using this DB.
      -- Rate keys are SHA-256 hashes; raw usernames/IP addresses are not stored.
      CREATE TABLE IF NOT EXISTS login_rate_limits (
        rate_key TEXT NOT NULL,
        window_started_at INTEGER NOT NULL,
        count INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (rate_key, window_started_at)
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

      -- Clinical-to-reception hand-off notes only. No financial records are
      -- stored here; these rows never affect invoices, payments or revenue.
      CREATE TABLE IF NOT EXISTS collection_requests (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        status TEXT NOT NULL,
        json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_collection_requests_pending_session
        ON collection_requests(session_id) WHERE status = 'pending';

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
    `);
  }

  /**
   * Upgrade the users table to the v4 shape used by role/permission management.
   * The one-time production upgrade was preceded by a verified VACUUM INTO
   * backup; this idempotent guard keeps fresh and upgraded databases aligned.
   */
  private migrateUserRolesV4(): void {
    const columns = (
      this.db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>
    ).map((column) => column.name);
    const hasV4Columns =
      columns.includes('permissions_json') &&
      columns.includes('must_change_password') &&
      columns.includes('password_changed_at');
    const marker = this.db
      .prepare("SELECT value FROM schema_meta WHERE key = 'user_roles_v4'")
      .get() as { value: string } | undefined;

    if (hasV4Columns) {
      if (!marker) {
        this.db
          .prepare("INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('user_roles_v4', 'applied')")
          .run();
      }
      return;
    }
    if (marker?.value === 'applied') throw new Error('ERR_PARTIAL_USER_V4_SCHEMA');
    if (this.db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'users_v4'").get()) {
      throw new Error('ERR_USERS_V4_TABLE_EXISTS');
    }

    const unexpectedRefs = this.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND sql LIKE '%REFERENCES users%' AND name <> 'sessions'")
      .all() as Array<{ name: string }>;
    if (unexpectedRefs.length > 0) throw new Error('ERR_UNEXPECTED_USERS_FK');
    const unexpectedObjects = this.db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type IN ('index','trigger','view') AND (tbl_name = 'users' OR sql LIKE '%users%') AND name NOT LIKE 'sqlite_autoindex_%'"
      )
      .all() as Array<{ name: string }>;
    if (unexpectedObjects.length > 0) throw new Error('ERR_UNEXPECTED_USERS_OBJECT');

    this.db.exec('PRAGMA foreign_keys = OFF;');
    try {
      this.inTransaction(() => {
        const count = (table: string): number =>
          (this.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
        const hashes = (): string =>
          JSON.stringify(
            this.db.prepare('SELECT id, password_hash FROM users ORDER BY id').all()
          );
        const owner = (): string =>
          JSON.stringify(
            this.db
              .prepare("SELECT id, username, role, password_hash FROM users WHERE id = 'usr-owner'")
              .get()
          );
        const sessions = (): string =>
          JSON.stringify(
            this.db
              .prepare('SELECT session_id, user_id, expires_at, created_at FROM sessions ORDER BY session_id')
              .all()
          );

        const beforeUsers = count('users');
        const beforeSessions = count('sessions');
        const beforeHashes = hashes();
        const beforeOwner = owner();
        const beforeSessionsRows = sessions();

        this.db.exec(`
          CREATE TABLE users_v4 (
            id TEXT PRIMARY KEY,
            username TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL CHECK(role IN (
              'owner','admin','receptionist','therapist','hr','it_support',
              'doctor','doctor_assistant','accountant'
            )),
            display_name TEXT NOT NULL,
            employee_id TEXT,
            therapist_id TEXT,
            title TEXT NOT NULL,
            initials TEXT NOT NULL,
            avatar_url TEXT,
            permissions_json TEXT NOT NULL DEFAULT '{}',
            must_change_password INTEGER NOT NULL DEFAULT 0,
            password_changed_at TEXT
          );

          INSERT INTO users_v4
            (id, username, password_hash, role, display_name, employee_id,
             therapist_id, title, initials, avatar_url)
          SELECT id, username, password_hash, role, display_name, employee_id,
                 therapist_id, title, initials, avatar_url
          FROM users;
        `);

        if (count('users_v4') !== beforeUsers) throw new Error('ERR_USER_COPY_COUNT_MISMATCH');
        const copiedHashes = JSON.stringify(
          this.db.prepare('SELECT id, password_hash FROM users_v4 ORDER BY id').all()
        );
        if (copiedHashes !== beforeHashes) throw new Error('ERR_USER_HASH_COPY_MISMATCH');

        this.db.exec('DROP TABLE users;');
        this.db.exec('ALTER TABLE users_v4 RENAME TO users;');
        this.db
          .prepare("INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('user_roles_v4', 'applied')")
          .run();

        if (count('users') !== beforeUsers) throw new Error('ERR_USER_COUNT_MISMATCH');
        if (count('sessions') !== beforeSessions) throw new Error('ERR_SESSION_COUNT_MISMATCH');
        if (hashes() !== beforeHashes) throw new Error('ERR_USER_HASH_MISMATCH');
        if (owner() !== beforeOwner) throw new Error('ERR_OWNER_ROW_MISMATCH');
        if (sessions() !== beforeSessionsRows) throw new Error('ERR_SESSION_ROWS_MISMATCH');
        const orphans = (
          this.db
            .prepare('SELECT COUNT(*) AS n FROM sessions s LEFT JOIN users u ON u.id = s.user_id WHERE u.id IS NULL')
            .get() as { n: number }
        ).n;
        if (orphans !== 0) throw new Error('ERR_ORPHAN_SESSIONS');
        const sessionsSql = (
          this.db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'sessions'").get() as
            | { sql: string }
            | undefined
        )?.sql;
        if (!sessionsSql?.includes('REFERENCES users(id)')) throw new Error('ERR_SESSIONS_FK_BROKEN');
        const fkViolations = this.db.prepare('PRAGMA foreign_key_check').all();
        if (fkViolations.length > 0) throw new Error('ERR_FOREIGN_KEY_CHECK');
        const integrity = this.db.prepare('PRAGMA integrity_check').all() as Array<{ integrity_check: string }>;
        if (integrity.length !== 1 || integrity[0].integrity_check !== 'ok') {
          throw new Error('ERR_INTEGRITY_CHECK');
        }
      });
    } finally {
      this.db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  private migrateLegacyTables(): void {
    // Migrate legacy 3-role users table CHECK constraint safely if needed
    const usersSchema = this.db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
      .get() as { sql?: string } | undefined;
    if (usersSchema?.sql && !usersSchema.sql.includes("'admin'")) {
      this.db.exec('PRAGMA foreign_keys = OFF;');
      this.inTransaction(() => {
        this.db.exec(`
          CREATE TABLE users_v3 (
            id TEXT PRIMARY KEY,
            username TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL CHECK(role IN ('owner', 'admin', 'receptionist', 'therapist')),
            display_name TEXT NOT NULL,
            employee_id TEXT,
            therapist_id TEXT,
            title TEXT NOT NULL,
            initials TEXT NOT NULL,
            avatar_url TEXT
          );
          INSERT INTO users_v3 SELECT * FROM users;
          DROP TABLE users;
          ALTER TABLE users_v3 RENAME TO users;
        `);
      });
      this.db.exec('PRAGMA foreign_keys = ON;');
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
        provisionDemoAccounts(
          this.db,
          this.demoAccountConfig,
          hashPassword,
          verifyPassword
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

  private ensureV3Migrations(): void {
    const now = new Date().toISOString();
    this.inTransaction(() => {
      provisionDemoAccounts(
        this.db,
        this.demoAccountConfig,
        hashPassword,
        verifyPassword
        );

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

      // Non-destructively ensure new clinic_settings keys exist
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
        };
        this.db
          .prepare('INSERT OR REPLACE INTO clinic_settings (id, json, updated_at) VALUES (?, ?, ?)')
          .run(merged.id, JSON.stringify(merged), now);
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

  // Auth queries
  public getUserByUsername(username: string): StaffAccountRow | null {
    const row = this.db
      .prepare('SELECT * FROM users WHERE username = ?')
      .get(username.trim().toLowerCase()) as StaffAccountRow | undefined;
    return row ?? null;
  }

  private parsePermissions(raw: string | null | undefined): PermissionOverrides | null {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const clean: PermissionOverrides = {};
      for (const module of PERMISSION_MODULES) {
        const value = parsed[module];
        if (!Array.isArray(value)) continue;
        const actions = value.filter((action): action is PermissionAction =>
          PERMISSION_ACTIONS.includes(action as PermissionAction)
        );
        if (actions.length > 0) clean[module] = actions;
      }
      return clean;
    } catch {
      return null;
    }
  }

  private serializePermissions(permissions: PermissionOverrides | null | undefined): string {
    if (!permissions) return '{}';
    const clean: PermissionOverrides = {};
    for (const module of PERMISSION_MODULES) {
      const actions = permissions[module];
      if (!actions) continue;
      const valid = actions.filter((action) => PERMISSION_ACTIONS.includes(action));
      if (valid.length > 0) clean[module] = valid;
    }
    return JSON.stringify(clean);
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
      permissions: this.parsePermissions(row.permissions_json),
      mustChangePassword: row.must_change_password === 1,
      passwordChangedAt: row.password_changed_at ?? undefined,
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

  /** True when this rate key has reached maxFailures in the current window. */
  public isLoginRateLimited(
    rateKey: string,
    maxFailures: number,
    windowMs: number,
    now = Date.now()
  ): boolean {
    const windowStartedAt = Math.floor(now / windowMs) * windowMs;
    const row = this.db
      .prepare(
        `SELECT count FROM login_rate_limits
         WHERE rate_key = ? AND window_started_at = ?`
      )
      .get(rateKey, windowStartedAt) as { count: number } | undefined;
    return (row?.count ?? 0) >= maxFailures;
  }

  /**
   * Atomically record a failed login. SQLite serializes concurrent writers, so
   * multiple server instances sharing this DB cannot lose increments.
   */
  public recordLoginFailure(rateKey: string, windowMs: number, now = Date.now()): number {
    const windowStartedAt = Math.floor(now / windowMs) * windowMs;
    this.db
      .prepare(
        `INSERT INTO login_rate_limits (rate_key, window_started_at, count)
         VALUES (?, ?, 1)
         ON CONFLICT(rate_key, window_started_at)
         DO UPDATE SET count = count + 1`
      )
      .run(rateKey, windowStartedAt);
    const row = this.db
      .prepare(
        `SELECT count FROM login_rate_limits
         WHERE rate_key = ? AND window_started_at = ?`
      )
      .get(rateKey, windowStartedAt) as { count: number };
    return row.count;
  }

  /** Successful authentication clears prior failures for this key. */
  public clearLoginFailures(rateKey: string): void {
    this.db.prepare('DELETE FROM login_rate_limits WHERE rate_key = ?').run(rateKey);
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
    if (Date.parse(row.expires_at) <= Date.now()) {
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

  /** Invalidate every active session for a user (used after a role change). */
  public deleteSessionsForUser(userId: string): void {
    this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }

  public getUserById(userId: string): StaffAccountRow | null {
    const row = this.db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(userId) as StaffAccountRow | undefined;
    return row ?? null;
  }

  private mapStaffUser(row: StaffAccountRow): StaffUser {
    const user = this.mapUserRow(row);
    return {
      ...user,
      isCurrentOwner: row.role === 'owner',
      mustChangePassword: user.mustChangePassword === true,
      permissions: user.permissions ?? null,
    };
  }

  public listUsers(): StaffUser[] {
    const rows = this.db
      .prepare('SELECT * FROM users ORDER BY role, display_name')
      .all() as unknown as StaffAccountRow[];
    return rows.map((row) => this.mapStaffUser(row));
  }

  public createStaffUser(params: {
    actor: AuthUser;
    username: string;
    displayName: string;
    password: string;
    role: UserRole;
    employeeId?: string;
    therapistId?: string;
    title?: string;
    permissions?: PermissionOverrides;
    deviceId: string;
  }): StaffUser {
    return this.inTransaction(() => {
      const roleError = validateUserCreation(params.actor, params.role);
      if (roleError) throw new Error(roleError);
      const username = params.username.trim().toLowerCase();
      if (!/^[a-z0-9._-]{3,32}$/.test(username)) throw new Error('ERR_INVALID_USERNAME');
      const displayName = params.displayName.trim();
      if (!displayName) throw new Error('ERR_INVALID_DISPLAY_NAME');
      if (params.password.length < 8) throw new Error('ERR_WEAK_PASSWORD');
      if (this.getUserByUsername(username)) throw new Error('ERR_USERNAME_TAKEN');

      // Therapist linkage is only meaningful for clinician-scoped roles.
      // Unrelated roles must not fail because of an irrelevant Therapist ID,
      // and must never be silently linked to a therapist profile.
      const therapistLinked = requiresTherapistLink(params.role);
      const therapistId = therapistLinked ? params.therapistId?.trim() : undefined;
      if (therapistLinked && !therapistId) throw new Error('ERR_THERAPIST_REQUIRED');
      if (
        therapistId &&
        !this.readJsonById<Therapist>('therapists', therapistId)
      ) {
        throw new Error('ERR_THERAPIST_NOT_FOUND');
      }

      const now = new Date().toISOString();
      const id = `usr-${crypto.randomUUID()}`;
      const requestedPermissions = params.permissions ?? {};
      if (
        !canModifyUserPermissions(
          params.actor,
          { id, role: params.role },
          requestedPermissions
        )
      ) {
        throw new Error('ERR_PERMISSION_DENIED');
      }
      const initials =
        displayName
          .split(/\s+/)
          .slice(0, 2)
          .map((part) => part[0]?.toUpperCase() ?? '')
          .join('') || 'ST';
      this.db
        .prepare(
          `INSERT INTO users
            (id, username, password_hash, role, display_name, employee_id,
             therapist_id, title, initials, avatar_url, permissions_json,
             must_change_password, password_changed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL)`
        )
        .run(
          id,
          username,
          hashPassword(params.password),
          params.role,
          displayName,
          params.employeeId?.trim() || null,
          therapistId || null,
          params.title?.trim() || params.role,
          initials,
          null,
          this.serializePermissions(requestedPermissions)
        );
      const created = this.getUserById(id)!;
      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: now,
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'user',
        entityId: id,
        action: 'user_create',
        summary: `Created ${params.role} staff account ${username}`,
        afterValue: `${displayName} (${params.role})`,
        result: 'Success',
      });
      return this.mapStaffUser(created);
    });
  }

  public updateStaffUserRole(params: {
    actor: AuthUser;
    userId: string;
    nextRole: UserRole;
    deviceId: string;
  }): StaffUser {
    return this.inTransaction(() => {
      const target = this.getUserById(params.userId);
      if (!target) throw new Error('ERR_USER_NOT_FOUND');
      const roleError = validateUserRoleChange(
        params.actor,
        this.mapUserRow(target),
        params.nextRole
      );
      if (roleError) throw new Error(roleError);

      const therapistLinked = requiresTherapistLink(params.nextRole);
      const nextTherapistId = therapistLinked ? target.therapist_id?.trim() : undefined;
      if (therapistLinked && !nextTherapistId) throw new Error('ERR_THERAPIST_REQUIRED');
      if (
        nextTherapistId &&
        !this.readJsonById<Therapist>('therapists', nextTherapistId)
      ) {
        throw new Error('ERR_THERAPIST_NOT_FOUND');
      }

      const now = new Date().toISOString();
      this.db
        .prepare(
          'UPDATE users SET role = ?, title = ?, therapist_id = ?, permissions_json = ? WHERE id = ?'
        )
        .run(
          params.nextRole,
          params.nextRole,
          nextTherapistId || null,
          '{}',
          target.id
        );
      // A role change must take effect immediately for the target's active
      // sessions; otherwise stale client roles could still reach the API.
      this.deleteSessionsForUser(target.id);
      const updated = this.getUserById(target.id)!;
      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: now,
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'role',
        entityId: target.id,
        action: 'role_change',
        summary: `Changed ${target.username} role from ${target.role} to ${params.nextRole}`,
        beforeValue: target.role,
        afterValue: params.nextRole,
        result: 'Success',
      });
      return this.mapStaffUser(updated);
    });
  }

  public updateUserPermissions(params: {
    actor: AuthUser;
    userId: string;
    permissions: PermissionOverrides;
    deviceId: string;
  }): StaffUser {
    return this.inTransaction(() => {
      const target = this.getUserById(params.userId);
      if (!target) throw new Error('ERR_USER_NOT_FOUND');
      if (
        !canModifyUserPermissions(
          params.actor,
          { id: target.id, role: target.role },
          params.permissions
        )
      ) {
        throw new Error('ERR_PERMISSION_DENIED');
      }
      const before = this.serializePermissions(
        this.parsePermissions(target.permissions_json)
      );
      const after = this.serializePermissions(params.permissions);
      this.db
        .prepare('UPDATE users SET permissions_json = ? WHERE id = ?')
        .run(after, target.id);
      this.deleteSessionsForUser(target.id);
      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: new Date().toISOString(),
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'rbac',
        entityId: target.id,
        action: 'permission_change',
        summary: `Updated granular permissions for ${target.username}`,
        beforeValue: before,
        afterValue: after,
        result: 'Success',
      });
      return this.mapStaffUser(this.getUserById(target.id)!);
    });
  }

  public changeUserPassword(params: {
    userId: string;
    currentPassword: string;
    newPassword: string;
    deviceId: string;
  }): { sessionId: string; expiresAt: string; user: AuthUser } {
    return this.inTransaction(() => {
      const row = this.getUserById(params.userId);
      if (!row) throw new Error('ERR_USER_NOT_FOUND');
      if (!verifyPassword(params.currentPassword, row.password_hash)) {
        throw new Error('ERR_INVALID_CURRENT_PASSWORD');
      }
      if (params.newPassword.length < 8) throw new Error('ERR_WEAK_PASSWORD');
      if (verifyPassword(params.newPassword, row.password_hash)) {
        throw new Error('ERR_PASSWORD_REUSE');
      }
      const now = new Date().toISOString();
      this.db
        .prepare(
          'UPDATE users SET password_hash = ?, must_change_password = 0, password_changed_at = ? WHERE id = ?'
        )
        .run(hashPassword(params.newPassword), now, row.id);
      this.deleteSessionsForUser(row.id);
      const session = this.createSession(row.id);
      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: now,
        actor: row.display_name,
        actorRole: row.role,
        deviceId: params.deviceId,
        entityType: 'auth',
        entityId: row.id,
        action: 'password_change',
        summary: `Password changed for ${row.username}`,
        result: 'Success',
      });
      return {
        ...session,
        user: this.mapUserRow(this.getUserById(row.id)!),
      };
    });
  }

  public resetTemporaryPassword(params: {
    actor: AuthUser;
    userId: string;
    password: string;
    deviceId: string;
  }): StaffUser {
    return this.inTransaction(() => {
      if (params.actor.role !== 'owner') throw new Error('ERR_FORBIDDEN_ROLE');
      const target = this.getUserById(params.userId);
      if (!target) throw new Error('ERR_USER_NOT_FOUND');
      if (target.role === 'owner') throw new Error('ERR_OWNER_PROTECTED');
      if (target.id === params.actor.id) throw new Error('ERR_SELF_PASSWORD_RESET');
      if (params.password.length < 8) throw new Error('ERR_WEAK_PASSWORD');
      this.db
        .prepare(
          'UPDATE users SET password_hash = ?, must_change_password = 1, password_changed_at = NULL WHERE id = ?'
        )
        .run(hashPassword(params.password), target.id);
      this.deleteSessionsForUser(target.id);
      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: new Date().toISOString(),
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'auth',
        entityId: target.id,
        action: 'password_reset',
        summary: `Temporary password reissued for ${target.username}`,
        result: 'Success',
      });
      return this.mapStaffUser(this.getUserById(target.id)!);
    });
  }

  public listDemoAccounts(): Array<{
    username: string;
    role: UserRole;
    displayName: string;
    title: string;
  }> {
    return listDemoAccountPublicInfo(this.demoAccountConfig);
  }

  public isDemoAccount(user: { id: string; username: string }): boolean {
    return isDemoAccountIdentity(user);
  }

  // Entity Readers
  private readAllJson<T>(table: string, orderBy = 'rowid DESC'): T[] {
    const rows = this.db
      .prepare(`SELECT json FROM ${table} ORDER BY ${orderBy}`)
      .all() as Array<{ json: string }>;
    return rows.map((r) => JSON.parse(r.json) as T);
  }

  private readJsonById<T>(table: string, id: string): T | null {
    const row = this.db
      .prepare(`SELECT json FROM ${table} WHERE id = ?`)
      .get(id) as { json: string } | undefined;
    return row ? (JSON.parse(row.json) as T) : null;
  }

  public getPatientById(id: string): Patient | null {
    return this.readJsonById<Patient>('patients', id);
  }

  public canActorAccessPatient(
    actor: AuthUser,
    patientId: string,
    clinical = true
  ): boolean {
    const patient = this.getPatientById(patientId);
    if (!patient) return false;
    return clinical
      ? canReadClinicalRecord(patient, actor)
      : canAccessPatientId(patientId, new Map([[patientId, patient]]), actor);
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
      paymentPermissions: {
        ...INITIAL_SETTINGS.paymentPermissions!,
        ...(parsed.paymentPermissions ?? {}),
      },
      discountPolicy: {
        ...INITIAL_SETTINGS.discountPolicy!,
        ...(parsed.discountPolicy ?? {}),
      },
      printerConfig: {
        ...INITIAL_SETTINGS.printerConfig!,
        ...(parsed.printerConfig ?? {}),
      },
    };
  }

  public saveClinicSettings(settings: ClinicSettings): void {
    this.db
      .prepare('INSERT OR REPLACE INTO clinic_settings (id, json, updated_at) VALUES (?, ?, ?)')
      .run(settings.id, JSON.stringify(settings), new Date().toISOString());
  }

  public getFullState(actor: AuthUser) {
    const role = actor.role;
    const includeFinancials =
      role === 'owner' || role === 'admin' || role === 'receptionist' || role === 'accountant';
    // Audit logs remain restricted to Owner/Admin even when a clinical role
    // is clinic-wide for patient projection.
    const includeAudit = role === 'owner' || role === 'admin';
    const includeMonitoring = role === 'owner' || role === 'admin' || role === 'it_support';

    const allPatients = this.readAllJson<Patient>('patients');
    const allPatientsById = new Map(allPatients.map((patient) => [patient.id, patient]));
    const patients = allPatients
      .map((patient) => projectPatientForRole(patient, actor))
      .filter((patient): patient is Patient => patient !== null);
    const appointments = this.readAllJson<Appointment>('appointments')
      .map((appointment) =>
        projectAppointmentForRole(
          appointment,
          actor,
          allPatientsById.get(appointment.patientId)
        )
      )
      .filter((appointment): appointment is Appointment => appointment !== null);
    const deviceRows = this.db
      .prepare('SELECT id, device_id FROM appointments')
      .all() as Array<{ id: string; device_id: string }>;
    const appointmentDeviceMap: Record<string, string> = {};
    for (const r of deviceRows) {
      appointmentDeviceMap[r.id] = r.device_id;
    }

    const allPlans = this.readAllJson<TreatmentPlan>('treatment_plans');
    const plans = isClinicWideRole(role)
      ? allPlans
      : role === 'therapist'
        ? allPlans.filter((plan) => canAccessPlan(plan, allPatientsById, actor))
        : [];
    const plansById = new Map(plans.map((plan) => [plan.id, plan]));
    const allPlanVersions = this.readAllJson<TreatmentPlanVersion>(
      'treatment_plan_versions',
      'version DESC, created_at DESC'
    );
    const planVersions = isClinicWideRole(role)
      ? allPlanVersions
      : role === 'therapist'
        ? allPlanVersions.filter((version) =>
            canAccessPlanVersion(version, plansById, allPatientsById, actor)
          )
        : [];
    const allSessions = this.readAllJson<TreatmentSession>('treatment_sessions');
    const sessions = allSessions
      .map((session) =>
        projectSessionForRole(
          session,
          actor,
          allPatientsById.get(session.patientId)
        )
      )
      .filter((session): session is TreatmentSession => session !== null);
    const paymentMethods = this.readAllJson<PaymentMethodConfig>('payment_methods').sort(
      (a, b) => a.sortOrder - b.sortOrder
    );

    return {
      patients,
      therapists: this.readAllJson<Therapist>('therapists'),
      treatmentRooms: this.readAllJson<TreatmentRoomRecord>('treatment_rooms'),
      plans,
      planVersions,
      sessions,
      appointments,
      appointmentDeviceMap,
      attachments: isClinicWideRole(role)
        ? this.readAllJson<MedicalAttachmentRecord>('medical_attachments')
        : role === 'therapist'
          ? this.readAllJson<MedicalAttachmentRecord>('medical_attachments').filter(
              (att) => canAccessAttachment(att, allPatientsById, actor)
            )
          : [],
      bodyAnnotations: isClinicWideRole(role)
        ? this.readAllJson<BodyAnnotationRecord>('body_annotations')
        : role === 'therapist'
          ? this.readAllJson<BodyAnnotationRecord>('body_annotations').filter(
              (annotation) => canAccessBodyAnnotation(annotation, allPatientsById, actor)
            )
          : [],
      invoices: includeFinancials ? this.readAllJson<Invoice>('invoices') : [],
      transactions: includeFinancials ? this.readAllJson<PaymentTransaction>('payments') : [],
      paymentMethods,
      custodyAccounts: includeFinancials
        ? this.readAllJson<CashCustodyAccount>('cash_custody_accounts')
        : [],
      handovers: includeFinancials ? this.readAllJson<CashHandover>('cash_handovers') : [],
      collectionRequests: this.listCollectionRequestsForActor(actor),
      auditLogs: includeAudit ? this.readAllJson<AuditLogEntry>('audit_logs', 'timestamp DESC') : [],
      technicalIssues: includeMonitoring
        ? this.readAllJson<TechnicalIssue>('technical_issues', 'timestamp DESC')
        : [],
      settings: projectClinicSettingsForRole(this.getClinicSettings(), role),
    };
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

      const configuredMethod = this.listPaymentMethods().find(
        (method) => method.code === params.method
      );
      if (configuredMethod && !configuredMethod.isActive) {
        throw new Error('ERR_PAYMENT_METHOD_INACTIVE');
      }

      const invoiceCurrency: CurrencyCode = resolveInvoiceCurrency(invoice);
      const collectorEmployeeId = resolveEmployeeId(params.actor.employeeId);
      let updatedCustody: CashCustodyAccount | null = null;
      if (params.method === 'Cash') {
        const custRows = this.db
          .prepare('SELECT json FROM cash_custody_accounts')
          .all() as Array<{ json: string }>;
        const accounts = custRows.map((r) => JSON.parse(r.json) as CashCustodyAccount);
        const drawer = accounts.find(
          (a) =>
            a.employeeId === collectorEmployeeId &&
            a.status === 'Open' &&
            (a.currency ?? LEGACY_INVOICE_CURRENCY) === invoiceCurrency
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
        summary: `Collected ${params.method} payment $${fromCents(amountCents).toFixed(2)} (${receiptNumber})`,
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

      const linkedPayment =
        (params.linkedPaymentId
          ? originalPayments.find((p) => p.id === params.linkedPaymentId)
          : undefined) ?? originalPayments[0];

      const invoiceCurrency: CurrencyCode = resolveInvoiceCurrency(invoice);
      const actorEmployeeId = resolveEmployeeId(params.actor.employeeId);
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
            (a.currency ?? LEGACY_INVOICE_CURRENCY) === invoiceCurrency
        );
        if (!drawer) {
          throw new Error('ERR_NO_OPEN_CUSTODY_DRAWER');
        }
        const expectedCents =
          toCents(drawer.openingBalance) +
          toCents(drawer.cashCollections) +
          toCents(drawer.cashReceivedFromHandover ?? 0) -
          toCents(drawer.cashRefunds ?? 0) -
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
      const refundReceipt = this.nextSequenceNumber('RFD', txDate);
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
        invoiceId: invoice.id,
        patientId: params.patientId || invoice.patientId,
        amount: fromCents(refundCents),
        currency: invoiceCurrency,
        method: params.refundChannel === 'Cash' ? 'Cash' : 'Bank Transfer',
        type: 'Refund',
        date: txDate,
        timestamp: params.timestamp ?? new Date().toTimeString().slice(0, 5),
        collectedByEmployeeId: actorEmployeeId,
        authorizedByEmployeeId: params.actor.id,
        authorizedByName: params.actor.displayName,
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
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'payment',
        entityId: newTx.id,
        action: 'refund',
        summary: `Issued ${params.refundChannel} refund $${fromCents(refundCents).toFixed(2)} (${refundReceipt}) against ${invoice.invoiceNumber}`,
        beforeValue: `paid=${invoice.paidAmount.toFixed(2)} status=${invoice.status}`,
        afterValue: `paid=${nextInvoice.paidAmount.toFixed(2)} status=${nextInvoice.status}`,
        result: 'Success',
      };
      this.appendAuditLog(auditEntry);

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

      const targetCurrency: CurrencyCode = resolveCustodyCurrency(
        params.handover.currency
      );
      const custRows = this.db
        .prepare('SELECT json FROM cash_custody_accounts')
        .all() as Array<{ json: string }>;
      const accounts = custRows.map((r) => JSON.parse(r.json) as CashCustodyAccount);
      const fromDrawer = accounts.find(
        (a) =>
          a.employeeId === params.handover.fromEmployeeId &&
          a.status === 'Open' &&
          resolveCustodyCurrency(a.currency) === targetCurrency
      );
      if (!fromDrawer) {
        throw new Error('ERR_SOURCE_DRAWER_CLOSED_OR_MISSING');
      }

      const fromExpectedCents =
        toCents(fromDrawer.openingBalance) +
        toCents(fromDrawer.cashCollections) +
        toCents(fromDrawer.cashReceivedFromHandover ?? 0) -
        toCents(fromDrawer.cashRefunds ?? 0) -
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
          resolveCustodyCurrency(a.currency) === targetCurrency
      );
      if (toDrawer) {
        const updatedTo: CashCustodyAccount = {
          ...toDrawer,
          cashReceivedFromHandover: fromCents(
            toCents(toDrawer.cashReceivedFromHandover ?? 0) + handoverCents
          ),
        };
        this.db
          .prepare('INSERT OR REPLACE INTO cash_custody_accounts (id, json, updated_at) VALUES (?, ?, ?)')
          .run(updatedTo.id, JSON.stringify(updatedTo), now);
        updatedAccounts.push(updatedTo);
      }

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
        summary: `Cash handover $${params.handover.actualAmount.toFixed(2)} from ${params.handover.fromEmployeeName} to ${params.handover.toEmployeeName}`,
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
        summary: `Closed cash custody drawer for ${nextAcc.employeeName} ($${nextAcc.actualCountedCash?.toFixed(2)})`,
        beforeValue: 'status=Open',
        afterValue: `status=Closed counted=${nextAcc.actualCountedCash?.toFixed(2)}`,
        result: 'Success',
      });

      return nextAcc;
    });
  }

  // Collection requests are workflow hand-off notes only. They never touch
  // invoices, payments, refunds, custody, or any revenue calculation.
  public createCollectionRequestAtomic(params: {
    actor: AuthUser;
    deviceId: string;
    sessionId: string;
    amountDue: number;
    note: string;
    requestId?: string;
    idempotencyKey?: string;
  }): { request: CollectionRequest; duplicate: boolean } {
    return this.inTransaction(() => {
      const idemKey = params.idempotencyKey;
      if (idemKey) {
        const existing = this.db
          .prepare('SELECT response_json FROM idempotency_records WHERE idempotency_key = ?')
          .get(idemKey) as { response_json: string } | undefined;
        if (existing) {
          const parsed = JSON.parse(existing.response_json) as {
            request: CollectionRequest;
          };
          return { request: parsed.request, duplicate: true };
        }
      }

      if (params.actor.role !== 'therapist') {
        throw new Error('ERR_FORBIDDEN_ROLE');
      }
      if (!params.actor.therapistId) {
        throw new Error('ERR_FORBIDDEN_THERAPIST_ASSIGNMENT');
      }
      const session = this.readJsonById<TreatmentSession>(
        'treatment_sessions',
        params.sessionId
      );
      if (!session) throw new Error('ERR_SESSION_NOT_FOUND');
      if (session.status !== 'completed') {
        throw new Error('ERR_SESSION_NOT_COMPLETED');
      }
      if (session.therapistId !== params.actor.therapistId) {
        throw new Error('ERR_FORBIDDEN_THERAPIST_ASSIGNMENT');
      }
      const patient = this.getPatientById(session.patientId);
      if (!patient || !canReadClinicalRecord(patient, params.actor)) {
        throw new Error('ERR_FORBIDDEN_PATIENT_SCOPE');
      }

      if (
        typeof params.amountDue !== 'number' ||
        !Number.isFinite(params.amountDue) ||
        toCents(params.amountDue) <= 0
      ) {
        throw new Error('ERR_INVALID_COLLECTION_AMOUNT');
      }
      const note = sanitizeLogString(params.note ?? '').trim();
      if (note.length < 3 || note.length > 500) {
        throw new Error('ERR_INVALID_COLLECTION_NOTE');
      }

      const pending = this.db
        .prepare("SELECT id FROM collection_requests WHERE session_id = ? AND status = 'pending'")
        .get(session.id) as { id: string } | undefined;
      if (pending) {
        throw new Error('ERR_DUPLICATE_COLLECTION_REQUEST');
      }

      const id = params.requestId || `cr-${crypto.randomUUID()}`;
      const alreadyStored = this.db
        .prepare('SELECT id FROM collection_requests WHERE id = ?')
        .get(id) as { id: string } | undefined;
      if (alreadyStored) {
        const stored = this.readAllJson<CollectionRequest>('collection_requests').find(
          (req) => req.id === id
        );
        if (stored) return { request: stored, duplicate: true };
      }

      const now = new Date().toISOString();
      const request: CollectionRequest = {
        id,
        sessionId: session.id,
        patientId: session.patientId,
        therapistId: session.therapistId,
        amountDue: fromCents(toCents(params.amountDue)),
        note,
        status: 'pending',
        requestedByName: params.actor.displayName,
        requestedAt: now,
        deviceId: params.deviceId,
      };
      this.db
        .prepare(
          'INSERT INTO collection_requests (id, session_id, status, json, created_at) VALUES (?, ?, ?, ?, ?)'
        )
        .run(id, session.id, 'pending', JSON.stringify(request), now);

      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: now,
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'collection_request',
        entityId: id,
        action: 'create',
        summary: `Therapist submitted collection request ${request.amountDue.toFixed(2)} for session ${session.id.slice(0, 12)}`,
        result: 'Success',
      });

      if (idemKey) {
        this.db
          .prepare(
            'INSERT INTO idempotency_records (idempotency_key, operation_id, entity_type, response_json, created_at) VALUES (?, ?, ?, ?, ?)'
          )
          .run(idemKey, id, 'collection_request', JSON.stringify({ request }), now);
      }
      return { request, duplicate: false };
    });
  }

  public listCollectionRequestsForActor(actor: AuthUser): CollectionRequest[] {
    const all = this.readAllJson<CollectionRequest>('collection_requests');
    if (isClinicWideRole(actor.role) || actor.role === 'receptionist') return all;
    if (actor.role === 'therapist' && actor.therapistId) {
      return all.filter((request) => request.therapistId === actor.therapistId);
    }
    return [];
  }

  public resolveCollectionRequestAtomic(params: {
    actor: AuthUser;
    deviceId: string;
    requestId: string;
    action: 'fulfil' | 'cancel';
    paymentTransactionId?: string;
    idempotencyKey: string;
  }): { request: CollectionRequest; duplicate: boolean } {
    return this.inTransaction(() => {
      const existing = this.db
        .prepare('SELECT response_json FROM idempotency_records WHERE idempotency_key = ?')
        .get(params.idempotencyKey) as { response_json: string } | undefined;
      if (existing) {
        const parsed = JSON.parse(existing.response_json) as {
          request: CollectionRequest;
        };
        return { request: parsed.request, duplicate: true };
      }

      if (
        !canCollectPayments(
          params.actor.role,
          this.getClinicSettings().paymentPermissions,
          params.actor.id
        )
      ) {
        throw new Error('ERR_FORBIDDEN_PAYMENT_PERMISSION');
      }
      if (params.action !== 'fulfil' && params.action !== 'cancel') {
        throw new Error('ERR_INVALID_COLLECTION_REQUEST_ACTION');
      }

      const request = this.readAllJson<CollectionRequest>('collection_requests').find(
        (item) => item.id === params.requestId
      );
      if (!request) throw new Error('ERR_COLLECTION_REQUEST_NOT_FOUND');
      if (request.status !== 'pending') {
        throw new Error('ERR_COLLECTION_REQUEST_RESOLVED');
      }

      let linkedPaymentId: string | undefined;
      if (params.action === 'fulfil') {
        if (!params.paymentTransactionId) {
          throw new Error('ERR_PAYMENT_TRANSACTION_REQUIRED');
        }
        const invoiceIds = this.readAllJson<Invoice>('invoices')
          .filter((invoice) => invoice.sessionId === request.sessionId)
          .map((invoice) => invoice.id);
        if (invoiceIds.length === 0) {
          throw new Error('ERR_NO_LINKED_INVOICE');
        }
        const payment = this.readAllJson<PaymentTransaction>('payments').find(
          (tx) =>
            tx.type === 'Payment' &&
            invoiceIds.includes(tx.invoiceId) &&
            tx.patientId === request.patientId &&
            tx.id === params.paymentTransactionId
        );
        if (!payment) {
          throw new Error('ERR_NO_LINKED_PAYMENT');
        }
        linkedPaymentId = payment.id;
      }

      const now = new Date().toISOString();
      const next: CollectionRequest = {
        ...request,
        status: params.action === 'fulfil' ? 'fulfilled' : 'cancelled',
        resolvedByName: params.actor.displayName,
        resolvedAt: now,
        ...(linkedPaymentId ? { linkedPaymentId } : {}),
      };
      this.db
        .prepare('UPDATE collection_requests SET status = ?, json = ? WHERE id = ?')
        .run(next.status, JSON.stringify(next), next.id);

      this.appendAuditLog({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: now,
        actor: params.actor.displayName,
        actorRole: params.actor.role,
        deviceId: params.deviceId,
        entityType: 'collection_request',
        entityId: next.id,
        action: params.action === 'fulfil' ? 'payment' : 'status_change',
        summary: `${params.action === 'fulfil' ? 'Fulfilled' : 'Cancelled'} collection request for session ${request.sessionId.slice(0, 12)}`,
        result: 'Success',
      });

      this.db
        .prepare(
          'INSERT INTO idempotency_records (idempotency_key, operation_id, entity_type, response_json, created_at) VALUES (?, ?, ?, ?, ?)'
        )
        .run(
          params.idempotencyKey,
          next.id,
          'collection_request',
          JSON.stringify({ request: next }),
          now
        );
      return { request: next, duplicate: false };
    });
  }

  public upsertPatient(params: {
    actor: AuthUser;
    deviceId: string;
    patient: Patient;
  }): Patient {
    const current = this.getPatientById(params.patient.id) ?? undefined;
    const merged = mergePatientUpdateForRole(
      current,
      params.patient,
      params.actor
    );
    if (!merged) throw new Error('ERR_FORBIDDEN_PATIENT_SCOPE');

    if (
      merged.treatingTherapistId &&
      !this.readJsonById<Therapist>('therapists', merged.treatingTherapistId)
    ) {
      throw new Error('ERR_INVALID_THERAPIST_ASSIGNMENT');
    }

    if (
      current &&
      current.treatingTherapistId !== merged.treatingTherapistId &&
      !canEditPatientAssignment(params.actor.role)
    ) {
      throw new Error('ERR_FORBIDDEN_PATIENT_ASSIGNMENT');
    }

    const now = new Date().toISOString();
    const existing = current !== undefined;

    this.db
      .prepare('INSERT OR REPLACE INTO patients (id, json, updated_at) VALUES (?, ?, ?)')
      .run(merged.id, JSON.stringify(merged), now);

    this.appendAuditLog({
      id: `aud-${crypto.randomUUID()}`,
      timestamp: now,
      actor: params.actor.displayName,
      actorRole: params.actor.role,
      deviceId: params.deviceId,
      entityType: 'patient',
      entityId: merged.id,
      action: existing ? 'update' : 'create',
      summary: existing
        ? `Updated patient chart for ${merged.name} (${merged.patientCode})`
        : `Registered new patient ${merged.name} (${merged.patientCode})`,
      result: 'Success',
    });

    return merged;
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

      if (params.actor.role === 'receptionist') {
        throw new Error('ERR_FORBIDDEN_CLINICAL_WRITE');
      }
      if (
        existingPlan &&
        existingPlan.patientId !== params.plan.patientId
      ) {
        throw new Error('ERR_FORBIDDEN_PATIENT_SCOPE');
      }
      const targetPatient = this.getPatientById(params.plan.patientId);
      if (!targetPatient || !canReadClinicalRecord(targetPatient, params.actor)) {
        throw new Error('ERR_FORBIDDEN_PATIENT_SCOPE');
      }
      if (
        params.actor.role === 'therapist' &&
        params.plan.therapistId !== params.actor.therapistId
      ) {
        throw new Error('ERR_FORBIDDEN_THERAPIST_ASSIGNMENT');
      }
      if (!this.readJsonById<Therapist>('therapists', params.plan.therapistId)) {
        throw new Error('ERR_INVALID_THERAPIST_ASSIGNMENT');
      }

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
      if (invoice.status === 'Refunded') {
        throw new Error('ERR_INVOICE_REFUNDED');
      }

      if (!Array.isArray(params.allocations) || params.allocations.length === 0) {
        throw new Error('ERR_INVALID_PAYMENT_AMOUNT');
      }

      const configuredMethods = this.listPaymentMethods();
      const methodByCode = new Map(
        configuredMethods.filter((m) => m.isActive).map((m) => [m.code, m])
      );

      const normalizedAllocations: PaymentAllocation[] = [];
      let totalCents = 0;
      for (const rawAlloc of params.allocations) {
        const cents = toCents(rawAlloc.amount);
        if (cents <= 0) {
          throw new Error('ERR_INVALID_PAYMENT_AMOUNT');
        }
        const configured = configuredMethods.find((m) => m.code === rawAlloc.methodCode);
        if (configured && !configured.isActive) {
          throw new Error('ERR_PAYMENT_METHOD_INACTIVE');
        }
        const cfg = methodByCode.get(rawAlloc.methodCode);
        const isCash = cfg ? cfg.isCash : Boolean(rawAlloc.isCash || rawAlloc.methodCode === 'Cash');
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

      const collectorEmployeeId = resolveEmployeeId(params.actor.employeeId);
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
            (a.currency ?? LEGACY_INVOICE_CURRENCY) === invoiceCurrency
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

      if (!SYNC_REPLAY_ENTITY_TYPES.has(op.entityType)) {
        results.push({
          operationId: op.operationId,
          status: 'rejected',
          error: 'ERR_FORBIDDEN_SYNC_ENTITY',
        });
        continue;
      }

      // Refresh the authorization indexes for every operation. Booking and
      // walk-in batches create parent records (patient/plan/appointment) before
      // their dependent children in the same push; a map built once before the
      // loop would make those parents invisible to the child authorization.
      const patients = this.readAllJson<Patient>('patients');
      const patientsById = new Map(patients.map((patient) => [patient.id, patient]));
      const plans = this.readAllJson<TreatmentPlan>('treatment_plans');
      const plansById = new Map(plans.map((plan) => [plan.id, plan]));

      if (!op.actorUserId || op.actorUserId !== params.actor.id) {
        results.push({
          operationId: op.operationId,
          status: 'rejected',
          error: op.actorUserId
            ? 'ERR_SYNC_ORIGIN_MISMATCH'
            : 'ERR_SYNC_ORIGIN_MISSING',
        });
        continue;
      }

      // RBAC check per entity type
      const isFinancialOp =
        op.entityType === 'invoice' ||
        op.entityType === 'payment' ||
        op.entityType === 'cash_custody' ||
        op.entityType === 'cash_handover';
      if (isFinancialOp && params.actor.role === 'therapist') {
        results.push({
          operationId: op.operationId,
          status: 'rejected',
          error: 'ERR_FORBIDDEN_ROLE',
        });
        continue;
      }
      // Admin collection rights are explicit, never role-implied.
      const requiresCollectionRight =
        op.entityType === 'invoice' ||
        op.entityType === 'payment' ||
        op.entityType === 'cash_handover';
      if (
        requiresCollectionRight &&
        !canCollectPayments(
          params.actor.role,
          this.getClinicSettings().paymentPermissions,
          params.actor.id
        )
      ) {
        results.push({
          operationId: op.operationId,
          status: 'rejected',
          error: 'ERR_FORBIDDEN_PAYMENT_PERMISSION',
        });
        continue;
      }
      if (
        op.entityType === 'collection_request' &&
        op.operationType !== 'create' &&
        op.operationType !== 'status_change'
      ) {
        results.push({
          operationId: op.operationId,
          status: 'rejected',
          error: 'ERR_FORBIDDEN_COLLECTION_REQUEST_OP',
        });
        continue;
      }
      if (
        op.entityType === 'collection_request' &&
        op.operationType === 'status_change' &&
        !canCollectPayments(
          params.actor.role,
          this.getClinicSettings().paymentPermissions,
          params.actor.id
        )
      ) {
        results.push({
          operationId: op.operationId,
          status: 'rejected',
          error: 'ERR_FORBIDDEN_PAYMENT_PERMISSION',
        });
        continue;
      }
      if (op.entityType === 'clinic_settings' && params.actor.role !== 'owner' && params.actor.role !== 'admin') {
        results.push({
          operationId: op.operationId,
          status: 'rejected',
          error: 'ERR_FORBIDDEN_ROLE',
        });
        continue;
      }

      const payload = op.payload as Record<string, unknown> | null;
      const payloadRecord = payload && typeof payload === 'object' ? payload : {};
      let authorizationError: string | null = null;

      if (op.entityType === 'patient') {
        const patient = (payloadRecord.patient ?? payload) as Patient | undefined;
        if (!patient?.id || patient.id !== op.entityId) {
          authorizationError = 'ERR_INVALID_PATIENT';
        } else {
          const existing = patientsById.get(patient.id);
          if (existing && !canReadPatient(existing, params.actor)) {
            authorizationError = 'ERR_FORBIDDEN_PATIENT_SCOPE';
          } else if (
            !existing &&
            params.actor.role === 'therapist' &&
            patient.treatingTherapistId !== params.actor.therapistId
          ) {
            authorizationError = 'ERR_FORBIDDEN_PATIENT_SCOPE';
          }
        }
      } else if (op.entityType === 'appointment') {
        const appointment = (payloadRecord.appointment ?? payload) as Appointment | undefined;
        const overrideValue = payloadRecord.forceOverride;
        const patient = appointment?.patientId
          ? patientsById.get(appointment.patientId)
          : undefined;
        const existing = appointment?.id
          ? this.readJsonById<Appointment>('appointments', appointment.id)
          : null;
        if (!appointment?.id || appointment.id !== op.entityId || !patient) {
          authorizationError = 'ERR_INVALID_APPOINTMENT';
        } else if (!canReadPatient(patient, params.actor)) {
          authorizationError = 'ERR_FORBIDDEN_PATIENT_SCOPE';
        } else if (
          existing &&
          existing.patientId !== appointment.patientId &&
          !isClinicWideRole(params.actor.role)
        ) {
          authorizationError = 'ERR_FORBIDDEN_PATIENT_SCOPE';
        } else if (
          params.actor.role === 'therapist' &&
          appointment.therapistId !== params.actor.therapistId
        ) {
          authorizationError = 'ERR_FORBIDDEN_THERAPIST_ASSIGNMENT';
        } else if (
          !this.readJsonById<Therapist>('therapists', appointment.therapistId)
        ) {
          authorizationError = 'ERR_INVALID_APPOINTMENT_THERAPIST';
        } else if (appointment.treatmentPlanId) {
          const linkedPlan = this.readJsonById<TreatmentPlan>(
            'treatment_plans',
            appointment.treatmentPlanId
          );
          if (!linkedPlan || linkedPlan.patientId !== appointment.patientId) {
            authorizationError = 'ERR_INVALID_APPOINTMENT_PLAN';
          }
        }
        if (!authorizationError && appointment?.sessionId) {
          const linkedSession = this.readJsonById<TreatmentSession>(
            'treatment_sessions',
            appointment.sessionId
          );
          if (
            linkedSession &&
            (linkedSession.appointmentId !== appointment.id ||
              linkedSession.patientId !== appointment.patientId)
          ) {
            authorizationError = 'ERR_INVALID_APPOINTMENT_SESSION';
          }
        }
        if (
          !authorizationError &&
          overrideValue !== undefined &&
          typeof overrideValue !== 'boolean'
        ) {
          authorizationError = 'ERR_INVALID_CONFLICT_OVERRIDE';
        } else if (
          !authorizationError &&
          overrideValue === true &&
          !isClinicWideRole(params.actor.role)
        ) {
          authorizationError = 'ERR_FORBIDDEN_CONFLICT_OVERRIDE';
        }
      } else if (op.entityType === 'treatment_plan') {
        const plan = (payloadRecord.plan ?? payload) as TreatmentPlan | undefined;
        const existing = plan?.id
          ? this.readJsonById<TreatmentPlan>('treatment_plans', plan.id)
          : null;
        if (!plan?.id || plan.id !== op.entityId) {
          authorizationError = 'ERR_INVALID_PLAN';
        } else if (
          existing && existing.patientId !== plan.patientId
        ) {
          authorizationError = 'ERR_INVALID_PLAN_PATIENT';
        } else if (
          !plan.patientId ||
          !canAccessPatientId(plan.patientId, patientsById, params.actor) ||
          params.actor.role === 'receptionist'
        ) {
          authorizationError = 'ERR_FORBIDDEN_PATIENT_SCOPE';
        } else if (
          params.actor.role === 'therapist' &&
          plan.therapistId !== params.actor.therapistId
        ) {
          authorizationError = 'ERR_FORBIDDEN_THERAPIST_ASSIGNMENT';
        }
      } else if (op.entityType === 'treatment_plan_version') {
        const version = (payloadRecord.version ?? payload) as TreatmentPlanVersion | undefined;
        const plan = version ? plansById.get(version.planId) : undefined;
        if (!version?.id || version.id !== op.entityId || !plan || plan.patientId !== version.patientId) {
          authorizationError = 'ERR_INVALID_PLAN_VERSION';
        } else if (
          !canAccessPlanVersion(version, plansById, patientsById, params.actor) ||
          params.actor.role === 'receptionist'
        ) {
          authorizationError = 'ERR_FORBIDDEN_PATIENT_SCOPE';
        }
      } else if (op.entityType === 'treatment_session') {
        const session = (payloadRecord.session ?? payload) as TreatmentSession | undefined;
        const patient = session?.patientId ? patientsById.get(session.patientId) : undefined;
        const appointment = session?.appointmentId
          ? this.readJsonById<Appointment>('appointments', session.appointmentId)
          : null;
        const existing = session?.id
          ? this.readJsonById<TreatmentSession>('treatment_sessions', session.id)
          : null;
        if (
          !session?.id ||
          session.id !== op.entityId ||
          !patient ||
          !appointment ||
          appointment.patientId !== session.patientId ||
          appointment.therapistId !== session.therapistId
        ) {
          authorizationError = 'ERR_INVALID_SESSION_RELATIONSHIP';
        } else if (!canReadPatient(patient, params.actor)) {
          authorizationError = 'ERR_FORBIDDEN_PATIENT_SCOPE';
        } else if (
          params.actor.role === 'therapist' &&
          session.therapistId !== params.actor.therapistId
        ) {
          authorizationError = 'ERR_FORBIDDEN_THERAPIST_ASSIGNMENT';
        } else if (params.actor.role === 'receptionist' && existing) {
          const operationalOnly =
            session.treatmentDetails === existing.treatmentDetails &&
            session.therapistNotes === existing.therapistNotes &&
            session.patientProgress === existing.patientProgress &&
            session.progressStatus === existing.progressStatus &&
            session.progressNote === existing.progressNote &&
            session.followUpRecommendation === existing.followUpRecommendation &&
            session.painScoreBefore === existing.painScoreBefore &&
            session.painScoreAfter === existing.painScoreAfter;
          if (!operationalOnly) authorizationError = 'ERR_FORBIDDEN_CLINICAL_WRITE';
        } else if (
          params.actor.role === 'receptionist' &&
          !existing &&
          op.operationType !== 'create'
        ) {
          authorizationError = 'ERR_FORBIDDEN_CLINICAL_WRITE';
        }
      } else if (op.entityType === 'medical_attachment') {
        const attachment = (payloadRecord.attachment ?? payload) as MedicalAttachmentRecord | undefined;
        if (!attachment?.id || attachment.id !== op.entityId) {
          authorizationError = 'ERR_INVALID_ATTACHMENT';
        } else if (
          !canAccessAttachment(attachment, patientsById, params.actor) ||
          params.actor.role === 'receptionist'
        ) {
          authorizationError = 'ERR_FORBIDDEN_PATIENT_SCOPE';
        } else if (attachment.invoiceId) {
          const invoice = this.readJsonById<Invoice>('invoices', attachment.invoiceId);
          if (!invoice || invoice.patientId !== attachment.patientId) {
            authorizationError = 'ERR_INVALID_ATTACHMENT_PARENT';
          }
        } else if (attachment.paymentTransactionId) {
          const transaction = this.readJsonById<PaymentTransaction>(
            'payments',
            attachment.paymentTransactionId
          );
          if (!transaction || transaction.patientId !== attachment.patientId) {
            authorizationError = 'ERR_INVALID_ATTACHMENT_PARENT';
          }
        }
      } else if (op.entityType === 'body_annotation') {
        const annotation = (payloadRecord.annotation ?? payload) as BodyAnnotationRecord | undefined;
        if (!annotation?.id || annotation.id !== op.entityId) {
          authorizationError = 'ERR_INVALID_ANNOTATION';
        } else if (
          !canAccessBodyAnnotation(annotation, patientsById, params.actor) ||
          params.actor.role === 'receptionist'
        ) {
          authorizationError = 'ERR_FORBIDDEN_PATIENT_SCOPE';
        } else if (
          params.actor.role === 'therapist' &&
          annotation.clinicianId !== params.actor.id
        ) {
          authorizationError = 'ERR_FORBIDDEN_CLINICIAN_ID';
        } else if (annotation.sessionId) {
          const session = this.readJsonById<TreatmentSession>(
            'treatment_sessions',
            annotation.sessionId
          );
          if (!session || session.patientId !== annotation.patientId) {
            authorizationError = 'ERR_INVALID_ANNOTATION_PARENT';
          }
        }
      } else if (op.entityType === 'collection_request') {
        const request = (payloadRecord.request ?? payload) as CollectionRequest | undefined;
        if (!request?.id || request.id !== op.entityId || !request.sessionId) {
          authorizationError = 'ERR_INVALID_COLLECTION_REQUEST';
        } else if (
          op.operationType === 'status_change' &&
          request.status !== 'fulfilled' &&
          request.status !== 'cancelled'
        ) {
          authorizationError = 'ERR_INVALID_COLLECTION_REQUEST';
        }
      } else if (op.entityType === 'invoice') {
        const invoice = (payloadRecord.invoice ?? payload) as Invoice | undefined;
        if (!invoice?.id || invoice.id !== op.entityId) {
          authorizationError = 'ERR_INVALID_INVOICE';
        } else if (op.operationType === 'update' && !invoice.discountAppliedAt) {
          // The only invoice mutation replayed through the outbox is an
          // offline discount. Everything else must use the atomic endpoints.
          authorizationError = 'ERR_FORBIDDEN_INVOICE_UPDATE';
        }
      } else if (op.entityType === 'cash_custody') {
        const account = (payloadRecord.account ?? payload) as CashCustodyAccount | undefined;
        if (!account?.id || account.id !== op.entityId) {
          authorizationError = 'ERR_INVALID_CUSTODY_ACCOUNT';
        } else if (
          op.operationType === 'create' &&
          (account.status !== 'Open' ||
            account.employeeId !== resolveEmployeeId(params.actor.employeeId) ||
            !Number.isFinite(account.openingBalance) ||
            account.openingBalance < 0)
        ) {
          authorizationError = 'ERR_INVALID_CUSTODY_ACCOUNT';
        }
      }

      if (authorizationError) {
        results.push({
          operationId: op.operationId,
          status: 'rejected',
          error: authorizationError,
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

      try {
        if (op.entityType === 'patient') {
          const payload = op.payload as { patient?: Patient } | Patient;
          const patient =
            payload && typeof payload === 'object' && 'patient' in payload && payload.patient
              ? payload.patient
              : (payload as Patient);
          if (patient?.id) {
            this.upsertPatient({
              actor: params.actor,
              deviceId: params.deviceId,
              patient,
            });
          }
        } else if (op.entityType === 'treatment_plan') {
          const payload = op.payload as { plan?: TreatmentPlan; changeSummary?: string } | TreatmentPlan;
          const plan =
            payload && typeof payload === 'object' && 'plan' in payload && payload.plan
              ? payload.plan
              : (payload as TreatmentPlan);
          const changeSummary =
            payload && typeof payload === 'object' && 'changeSummary' in payload && payload.changeSummary
              ? payload.changeSummary
              : 'Synced treatment plan update';
          if (plan?.id) {
            this.saveTreatmentPlanWithVersionAtomic({
              actor: params.actor,
              deviceId: params.deviceId,
              plan,
              changeSummary,
            });
          }
        } else if (op.entityType === 'treatment_plan_version') {
          const payload = op.payload as { version?: TreatmentPlanVersion } | TreatmentPlanVersion;
          const ver =
            payload &&
            typeof payload === 'object' &&
            'version' in payload &&
            typeof payload.version === 'object' &&
            payload.version !== null
              ? payload.version
              : (payload as TreatmentPlanVersion);
          if (ver?.id) {
            this.db
              .prepare(
                'INSERT OR IGNORE INTO treatment_plan_versions (id, plan_id, patient_id, version, json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
              )
              .run(ver.id, ver.planId, ver.patientId, ver.version, JSON.stringify(ver), now);
          }
        } else if (op.entityType === 'appointment') {
          const payload = op.payload as
            | { appointment?: Appointment; forceOverride?: boolean }
            | Appointment;
          const appt =
            payload && typeof payload === 'object' && 'appointment' in payload && payload.appointment
              ? payload.appointment
              : (payload as Appointment);
          const forceOverride =
            payload && typeof payload === 'object' && 'forceOverride' in payload
              ? payload.forceOverride === true
              : false;
          if (appt?.id) {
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
          if (sess?.id) {
            const sessionToStore: TreatmentSession =
              params.actor.role === 'receptionist'
                ? {
                    ...sess,
                    painScoreBefore: 0,
                    painScoreAfter: undefined,
                    treatmentDetails: '',
                    therapistNotes: '',
                    patientProgress: '',
                    progressStatus: undefined,
                    progressNote: undefined,
                    followUpRecommendation: '',
                    bodyAnnotations: undefined,
                  }
                : sess;
            this.db
              .prepare(
                'INSERT OR REPLACE INTO treatment_sessions (id, json, updated_at) VALUES (?, ?, ?)'
              )
              .run(sessionToStore.id, JSON.stringify(sessionToStore), now);
          }
        } else if (op.entityType === 'medical_attachment') {
          const payload = op.payload as
            | { attachment?: MedicalAttachmentRecord }
            | MedicalAttachmentRecord;
          const att =
            payload && typeof payload === 'object' && 'attachment' in payload && payload.attachment
              ? payload.attachment
              : (payload as MedicalAttachmentRecord);
          if (att?.id) {
            this.db
              .prepare(
                'INSERT OR REPLACE INTO medical_attachments (id, patient_id, json, created_at) VALUES (?, ?, ?, ?)'
              )
              .run(att.id, att.patientId, JSON.stringify(att), now);
          }
        } else if (op.entityType === 'body_annotation') {
          const payload = op.payload as
            | { annotation?: BodyAnnotationRecord }
            | BodyAnnotationRecord;
          const ann =
            payload && typeof payload === 'object' && 'annotation' in payload && payload.annotation
              ? payload.annotation
              : (payload as BodyAnnotationRecord);
          if (ann?.id) {
            this.db
              .prepare(
                'INSERT OR REPLACE INTO body_annotations (id, patient_id, session_id, json, created_at) VALUES (?, ?, ?, ?, ?)'
              )
              .run(ann.id, ann.patientId, ann.sessionId ?? null, JSON.stringify(ann), now);
          }
        } else if (op.entityType === 'invoice') {
          const payload = op.payload as { invoice?: Invoice } | Invoice;
          const inv =
            payload && typeof payload === 'object' && 'invoice' in payload && payload.invoice
              ? payload.invoice
              : (payload as Invoice);
          if (inv?.id) {
            if (op.operationType === 'update' && inv.discountAppliedAt) {
              // Re-apply through the policy-enforcing atomic path instead of
              // skipping an existing row with INSERT OR IGNORE.
              this.applyInvoiceDiscountAtomic({
                actor: params.actor,
                deviceId: params.deviceId,
                invoiceId: inv.id,
                discountType: inv.discountType ?? 'fixed',
                discountValue: inv.discountValue ?? 0,
                reason: inv.discountReason ?? '',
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
          const account = payload?.account;
          if (!account?.id) {
            results.push({
              operationId: op.operationId,
              status: 'rejected',
              error: 'ERR_INVALID_CUSTODY_ACCOUNT',
            });
            continue;
          }
          if (account.status === 'Closed' && account.actualCountedCash !== null) {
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
              accountId: account.id,
              actualCountedCash: account.actualCountedCash,
            });
          } else if (account.status === 'Open' && op.operationType === 'create') {
            // Offline drawer opens must reach the server. Without this replay,
            // the next snapshot drops the local drawer and offline cash
            // collections have no authoritative custody account to settle into.
            const currency = resolveCustodyCurrency(account.currency);
            const existingDrawer = this.readAllJson<CashCustodyAccount>(
              'cash_custody_accounts'
            ).find(
              (acc) =>
                acc.employeeId === account.employeeId &&
                acc.status === 'Open' &&
                resolveCustodyCurrency(acc.currency) === currency
            );
            if (!existingDrawer) {
              const accountToStore: CashCustodyAccount = {
                ...account,
                currency,
                date: account.date || new Date().toISOString().slice(0, 10),
              };
              this.db
                .prepare(
                  'INSERT OR IGNORE INTO cash_custody_accounts (id, json, updated_at) VALUES (?, ?, ?)'
                )
                .run(accountToStore.id, JSON.stringify(accountToStore), now);
              this.appendAuditLog({
                id: `aud-${crypto.randomUUID()}`,
                timestamp: now,
                actor: params.actor.displayName,
                actorRole: params.actor.role,
                deviceId: params.deviceId,
                entityType: 'cash_custody',
                entityId: accountToStore.id,
                action: 'create',
                summary: `Opened ${currency} shift cash drawer (${accountToStore.openingBalance.toFixed(2)} ${currency} float) from offline replay`,
                result: 'Success',
              });
            }
          }
        } else if (op.entityType === 'collection_request') {
          const payload = op.payload as
            | { request?: CollectionRequest }
            | CollectionRequest;
          const request =
            payload && typeof payload === 'object' && 'request' in payload && payload.request
              ? payload.request
              : (payload as CollectionRequest);
          if (request?.id && request?.sessionId) {
            if (op.operationType === 'status_change') {
              // Re-resolve authoritatively: the server rechecks that a real
              // payment exists for this session/patient before linking it.
              const action =
                request.status === 'fulfilled'
                  ? 'fulfil'
                  : request.status === 'cancelled'
                    ? 'cancel'
                    : null;
              if (action) {
                this.resolveCollectionRequestAtomic({
                  actor: params.actor,
                  deviceId: params.deviceId,
                  requestId: request.id,
                  action,
                  paymentTransactionId: request.linkedPaymentId,
                  idempotencyKey:
                    op.idempotencyKey || `cr-${action}:${request.id}:${params.actor.id}`,
                });
              }
            } else {
              this.createCollectionRequestAtomic({
                actor: params.actor,
                deviceId: params.deviceId,
                sessionId: request.sessionId,
                amountDue: request.amountDue,
                note: request.note,
                requestId: request.id,
                idempotencyKey: op.idempotencyKey || `cr:${request.id}`,
              });
            }
          }
        } else if (op.entityType === 'clinic_settings') {
          const payload = op.payload as { settings?: ClinicSettings };
          if (payload?.settings) {
            const current = this.getClinicSettings();
            const incoming = payload.settings;
            const discountChanged =
              incoming.discountPolicy !== undefined &&
              JSON.stringify(incoming.discountPolicy) !==
                JSON.stringify(current.discountPolicy);
            const permissionsChanged =
              incoming.paymentPermissions !== undefined &&
              JSON.stringify(incoming.paymentPermissions) !==
                JSON.stringify(current.paymentPermissions);
            const currencyChanged =
              incoming.activeCurrency !== undefined &&
              incoming.activeCurrency !== current.activeCurrency;
            if (
              params.actor.role !== 'owner' &&
              (discountChanged || permissionsChanged || currencyChanged)
            ) {
              results.push({
                operationId: op.operationId,
                status: 'rejected',
                error: 'ERR_FORBIDDEN_OWNER_ONLY',
              });
              continue;
            }
            if (
              incoming.activeCurrency !== undefined &&
              incoming.activeCurrency !== 'EGP' &&
              incoming.activeCurrency !== 'USD'
            ) {
              results.push({
                operationId: op.operationId,
                status: 'rejected',
                error: 'ERR_INVALID_CURRENCY',
              });
              continue;
            }
            const next: ClinicSettings = {
              ...current,
              ...incoming,
              id: 'clinic_default',
              discountPolicy: incoming.discountPolicy
                ? { ...(current.discountPolicy ?? {}), ...incoming.discountPolicy }
                : current.discountPolicy,
              paymentPermissions: incoming.paymentPermissions
                ? {
                    ...(current.paymentPermissions ?? {
                      adminPaymentCollectorUserIds: [],
                    }),
                    ...incoming.paymentPermissions,
                  }
                : current.paymentPermissions,
              printerConfig: incoming.printerConfig
                ? { ...(current.printerConfig ?? {}), ...incoming.printerConfig }
                : current.printerConfig,
              updatedAt: now,
              updatedBy: params.actor.displayName,
            };
            this.saveClinicSettings(next);
            this.appendAuditLog({
              id: `aud-${crypto.randomUUID()}`,
              timestamp: now,
              actor: params.actor.displayName,
              actorRole: params.actor.role,
              deviceId: params.deviceId,
              entityType: 'settings',
              entityId: next.id,
              action: 'update',
              summary: `Updated clinic settings from sync (currency=${next.activeCurrency ?? 'EGP'})`,
              beforeValue: JSON.stringify({
                currency: current.activeCurrency,
                discountPolicy: current.discountPolicy,
                paymentPermissions: current.paymentPermissions,
              }),
              afterValue: JSON.stringify({
                currency: next.activeCurrency,
                discountPolicy: next.discountPolicy,
                paymentPermissions: next.paymentPermissions,
              }),
              result: 'Success',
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
}

let clinicDbInstance: ClinicDatabase | undefined;

export function getClinicDatabase(): ClinicDatabase {
  if (!clinicDbInstance) clinicDbInstance = new ClinicDatabase();
  return clinicDbInstance;
}
