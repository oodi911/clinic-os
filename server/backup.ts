import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type {
  AuthUser,
  BackupRecord,
  BackupVerificationResult,
} from '../src/types/clinic.ts';
import type { ClinicDatabase } from './database.ts';

const BACKUP_ID_REGEX = /^clinic-backup-[0-9a-zA-Z_-]+\.sqlite$/;

const REQUIRED_TABLES = [
  'users',
  'patients',
  'appointments',
  'invoices',
  'payments',
];

const RESTORE_TABLES = [
  'schema_meta',
  'users',
  'sessions',
  'patients',
  'therapists',
  'treatment_rooms',
  'treatment_plans',
  'treatment_plan_versions',
  'treatment_sessions',
  'appointments',
  'invoices',
  'payments',
  'cash_custody_accounts',
  'cash_handovers',
  'medical_attachments',
  'body_annotations',
  'audit_logs',
  'idempotency_records',
  'technical_issues',
  'clinic_settings',
  'receipt_sequences',
  'payment_methods',
  'collection_requests',
];

export function getBackupsDirectory(clinicDb: ClinicDatabase): string {
  const dbFile = clinicDb.getDatabaseFilePath();
  if (!dbFile || dbFile === ':memory:') {
    throw new Error('ERR_BACKUP_UNSUPPORTED_IN_MEMORY');
  }
  const dir = path.resolve(path.dirname(dbFile), 'backups');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function resolveSafeBackupPath(
  backupsDir: string,
  backupId: string
): string {
  const trimmed = String(backupId ?? '').trim();
  if (!BACKUP_ID_REGEX.test(trimmed)) {
    throw new Error('ERR_INVALID_BACKUP_ID');
  }
  const resolvedBase = path.resolve(backupsDir);
  const candidate = path.resolve(resolvedBase, trimmed);
  if (!candidate.startsWith(resolvedBase + path.sep)) {
    throw new Error('ERR_INVALID_BACKUP_ID');
  }
  return candidate;
}

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function inspectSqliteSnapshot(
  filePath: string,
  expectedSha256?: string
): {
  integrityOk: boolean;
  hasRequiredTables: boolean;
  hasActiveOwner: boolean;
  sha256: string;
  sha256Matches: boolean;
  counts: BackupVerificationResult['counts'];
  error?: string;
} {
  const sha256 = sha256File(filePath);
  const sha256Matches = expectedSha256 ? sha256 === expectedSha256 : true;

  let snapshotDb: DatabaseSync | null = null;
  try {
    snapshotDb = new DatabaseSync(filePath, { readOnly: true });
    const integrityRow = snapshotDb
      .prepare('PRAGMA integrity_check;')
      .get() as { integrity_check?: string } | undefined;
    const integrityOk = integrityRow?.integrity_check === 'ok';

    const tableRows = snapshotDb
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as Array<{ name: string }>;
    const tableSet = new Set(tableRows.map((r) => r.name));
    const hasRequiredTables = REQUIRED_TABLES.every((t) => tableSet.has(t));

    const safeCount = (table: string): number => {
      if (!tableSet.has(table)) return 0;
      const row = snapshotDb!
        .prepare(`SELECT COUNT(*) AS c FROM "${table}"`)
        .get() as { c: number } | undefined;
      return row?.c ?? 0;
    };

    let activeOwnerCount = 0;
    if (tableSet.has('users')) {
      const cols = (
        snapshotDb.prepare('PRAGMA table_info(users)').all() as Array<{
          name: string;
        }>
      ).map((c) => c.name);
      const query = cols.includes('is_active')
        ? "SELECT COUNT(*) AS c FROM users WHERE role = 'owner' AND COALESCE(is_active, 1) = 1"
        : "SELECT COUNT(*) AS c FROM users WHERE role = 'owner'";
      const ownerRow = snapshotDb.prepare(query).get() as { c: number } | undefined;
      activeOwnerCount = ownerRow?.c ?? 0;
    }

    return {
      integrityOk,
      hasRequiredTables,
      hasActiveOwner: activeOwnerCount >= 1,
      sha256,
      sha256Matches,
      counts: {
        users: safeCount('users'),
        patients: safeCount('patients'),
        appointments: safeCount('appointments'),
        invoices: safeCount('invoices'),
        payments: safeCount('payments'),
      },
    };
  } catch (err) {
    return {
      integrityOk: false,
      hasRequiredTables: false,
      hasActiveOwner: false,
      sha256,
      sha256Matches,
      counts: { users: 0, patients: 0, appointments: 0, invoices: 0, payments: 0 },
      error: err instanceof Error ? err.message : 'ERR_BACKUP_INSPECT_FAILED',
    };
  } finally {
    if (snapshotDb) {
      try {
        snapshotDb.close();
      } catch {
        // ignore close errors
      }
    }
  }
}

export function createBackup(
  clinicDb: ClinicDatabase,
  actor: AuthUser,
  deviceId: string,
  kind: BackupRecord['kind'] = 'manual'
): BackupRecord {
  if (actor.role !== 'owner' && actor.role !== 'admin') {
    throw new Error('ERR_FORBIDDEN_ROLE');
  }
  const backupsDir = getBackupsDirectory(clinicDb);
  const now = new Date();
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z');
  const suffix = crypto.randomBytes(3).toString('hex');
  const safeKind = kind === 'pre-restore' ? 'pre-restore' : 'manual';
  const filename = `clinic-backup-${safeKind}-${stamp}-${suffix}.sqlite`;
  const destPath = resolveSafeBackupPath(backupsDir, filename);

  // Consistent atomic SQLite snapshot (works cleanly under WAL mode)
  clinicDb.db.prepare('VACUUM INTO ?').run(destPath);

  const inspected = inspectSqliteSnapshot(destPath);
  if (!inspected.integrityOk || !inspected.hasRequiredTables) {
    try {
      fs.rmSync(destPath, { force: true });
    } catch {
      // ignore cleanup error
    }
    throw new Error('ERR_BACKUP_VERIFICATION_FAILED');
  }

  const stat = fs.statSync(destPath);
  const record: BackupRecord = {
    id: filename,
    filename,
    createdAt: now.toISOString(),
    createdBy: actor.displayName,
    kind: safeKind,
    sizeBytes: stat.size,
    sha256: inspected.sha256,
    integrityOk: inspected.integrityOk,
    counts: inspected.counts,
  };

  fs.writeFileSync(
    `${destPath}.meta.json`,
    JSON.stringify(record, null, 2),
    'utf8'
  );

  clinicDb.appendAuditLog({
    id: `aud-${crypto.randomUUID()}`,
    timestamp: record.createdAt,
    actor: actor.displayName,
    actorRole: actor.role,
    deviceId,
    entityType: 'backup',
    entityId: record.id,
    action: 'backup_create',
    summary: `Created verified ${safeKind} SQLite backup ${record.filename} (${record.sizeBytes} bytes, sha256=${record.sha256.slice(0, 12)})`,
    afterValue: JSON.stringify(record.counts),
    result: 'Success',
  });

  return record;
}

export function listBackups(clinicDb: ClinicDatabase): BackupRecord[] {
  let backupsDir: string;
  try {
    backupsDir = getBackupsDirectory(clinicDb);
  } catch {
    return [];
  }

  const entries = fs.readdirSync(backupsDir);
  const records: BackupRecord[] = [];
  for (const name of entries) {
    if (!BACKUP_ID_REGEX.test(name)) continue;
    const filePath = resolveSafeBackupPath(backupsDir, name);
    const metaPath = `${filePath}.meta.json`;
    if (fs.existsSync(metaPath)) {
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as BackupRecord;
        records.push(meta);
        continue;
      } catch {
        // fall through to live inspection
      }
    }
    const stat = fs.statSync(filePath);
    const inspected = inspectSqliteSnapshot(filePath);
    records.push({
      id: name,
      filename: name,
      createdAt: stat.mtime.toISOString(),
      createdBy: 'System',
      kind: name.includes('pre-restore') ? 'pre-restore' : 'manual',
      sizeBytes: stat.size,
      sha256: inspected.sha256,
      integrityOk: inspected.integrityOk,
      counts: inspected.counts,
    });
  }

  return records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getBackupHealthSummary(clinicDb: ClinicDatabase): {
  backupCount: number;
  lastBackupAt: string | null;
} {
  const backups = listBackups(clinicDb);
  return {
    backupCount: backups.length,
    lastBackupAt: backups[0]?.createdAt ?? null,
  };
}

export function verifyBackup(
  clinicDb: ClinicDatabase,
  backupId: string
): BackupVerificationResult {
  const backupsDir = getBackupsDirectory(clinicDb);
  const filePath = resolveSafeBackupPath(backupsDir, backupId);
  if (!fs.existsSync(filePath)) {
    throw new Error('ERR_BACKUP_NOT_FOUND');
  }

  let expectedSha: string | undefined;
  const metaPath = `${filePath}.meta.json`;
  if (fs.existsSync(metaPath)) {
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as BackupRecord;
      expectedSha = meta.sha256;
    } catch {
      expectedSha = undefined;
    }
  }

  const inspected = inspectSqliteSnapshot(filePath, expectedSha);
  return {
    backupId,
    verifiedAt: new Date().toISOString(),
    integrityOk: inspected.integrityOk && inspected.sha256Matches,
    hasRequiredTables: inspected.hasRequiredTables,
    hasActiveOwner: inspected.hasActiveOwner,
    sha256: inspected.sha256,
    counts: inspected.counts,
    error: !inspected.sha256Matches
      ? 'ERR_BACKUP_CHECKSUM_MISMATCH'
      : inspected.error,
  };
}

export function restoreBackup(
  clinicDb: ClinicDatabase,
  actor: AuthUser,
  deviceId: string,
  backupId: string,
  confirmPhrase: string
): {
  restoredBackupId: string;
  preRestoreBackup: BackupRecord;
  verification: BackupVerificationResult;
} {
  if (actor.role !== 'owner') {
    throw new Error('ERR_FORBIDDEN_OWNER_ONLY');
  }
  if (String(confirmPhrase ?? '').trim() !== 'RESTORE') {
    throw new Error('ERR_RESTORE_CONFIRMATION_REQUIRED');
  }

  const backupsDir = getBackupsDirectory(clinicDb);
  const filePath = resolveSafeBackupPath(backupsDir, backupId);
  if (!fs.existsSync(filePath)) {
    throw new Error('ERR_BACKUP_NOT_FOUND');
  }

  const verification = verifyBackup(clinicDb, backupId);
  if (
    !verification.integrityOk ||
    !verification.hasRequiredTables ||
    !verification.hasActiveOwner
  ) {
    throw new Error('ERR_BACKUP_CORRUPT');
  }

  // Always capture a verified pre-restore safety snapshot before modifying live tables
  const preRestoreBackup = createBackup(clinicDb, actor, deviceId, 'pre-restore');

  // Preserve current active actor session so the Owner is not locked out mid-restore
  const activeSessions = clinicDb.db
    .prepare('SELECT session_id, user_id, expires_at, created_at FROM sessions WHERE user_id = ?')
    .all(actor.id) as Array<{
    session_id: string;
    user_id: string;
    expires_at: string;
    created_at: string;
  }>;

  clinicDb.db.exec('PRAGMA foreign_keys = OFF;');
  clinicDb.db.prepare('ATTACH DATABASE ? AS backup_src').run(filePath);
  try {
    const srcTables = new Set(
      (
        clinicDb.db
          .prepare("SELECT name FROM backup_src.sqlite_master WHERE type = 'table'")
          .all() as Array<{ name: string }>
      ).map((r) => r.name)
    );
    const dstTables = new Set(
      (
        clinicDb.db
          .prepare("SELECT name FROM main.sqlite_master WHERE type = 'table'")
          .all() as Array<{ name: string }>
      ).map((r) => r.name)
    );

    clinicDb.inTransaction(() => {
      for (const table of RESTORE_TABLES) {
        if (!dstTables.has(table)) continue;
        clinicDb.db.exec(`DELETE FROM main."${table}";`);
        if (!srcTables.has(table)) continue;

        const srcCols = (
          clinicDb.db.prepare(`PRAGMA backup_src.table_info("${table}")`).all() as Array<{
            name: string;
          }>
        ).map((c) => c.name);
        const dstCols = new Set(
          (
            clinicDb.db.prepare(`PRAGMA main.table_info("${table}")`).all() as Array<{
              name: string;
            }>
          ).map((c) => c.name)
        );
        const commonCols = srcCols.filter((c) => dstCols.has(c));
        if (commonCols.length === 0) continue;

        const quoted = commonCols.map((c) => `"${c}"`).join(', ');
        clinicDb.db.exec(
          `INSERT INTO main."${table}" (${quoted}) SELECT ${quoted} FROM backup_src."${table}";`
        );
      }

      // Re-attach the Owner's current session if that Owner exists in the restored snapshot
      const ownerExists = clinicDb.db
        .prepare('SELECT id FROM main.users WHERE id = ?')
        .get(actor.id) as { id: string } | undefined;
      if (ownerExists) {
        const insSess = clinicDb.db.prepare(
          'INSERT OR IGNORE INTO main.sessions (session_id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
        );
        for (const s of activeSessions) {
          insSess.run(s.session_id, s.user_id, s.expires_at, s.created_at);
        }
      }
    });
  } finally {
    try {
      clinicDb.db.exec('DETACH DATABASE backup_src;');
    } catch {
      // ignore if already detached
    }
    clinicDb.db.exec('PRAGMA foreign_keys = ON;');
  }

  const liveIntegrity = clinicDb.db
    .prepare('PRAGMA integrity_check;')
    .get() as { integrity_check?: string } | undefined;
  if (liveIntegrity?.integrity_check !== 'ok') {
    throw new Error('ERR_RESTORE_INTEGRITY_FAILED');
  }

  clinicDb.appendAuditLog({
    id: `aud-${crypto.randomUUID()}`,
    timestamp: new Date().toISOString(),
    actor: actor.displayName,
    actorRole: actor.role,
    deviceId,
    entityType: 'backup',
    entityId: backupId,
    action: 'backup_restore',
    summary: `Restored SQLite database from backup ${backupId} (pre-restore safety snapshot: ${preRestoreBackup.filename})`,
    beforeValue: `preRestore=${preRestoreBackup.filename}`,
    afterValue: `restored=${backupId}`,
    result: 'Success',
  });

  return {
    restoredBackupId: backupId,
    preRestoreBackup,
    verification,
  };
}
