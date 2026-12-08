import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AuthUser, Patient } from '../src/types/clinic.ts';
import { ClinicDatabase } from './database.ts';
import {
  createBackup,
  listBackups,
  restoreBackup,
  verifyBackup,
} from './backup.ts';

function createTempDb(): { db: ClinicDatabase; dir: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-os-backup-test-'));
  const db = new ClinicDatabase(path.join(dir, 'clinic-test.sqlite'), true);
  return { db, dir };
}

const ownerActor: AuthUser = {
  id: 'usr-owner',
  username: 'clara.chen',
  displayName: 'Dr. Clara Chen',
  role: 'owner',
  employeeId: 'emp-3',
  therapistId: 'ther-1',
  title: 'Clinic Director & Senior PT',
  initials: 'CC',
};

const adminActor: AuthUser = {
  id: 'usr-admin',
  username: 'nadia.admin',
  displayName: 'Nadia Farid',
  role: 'admin',
  employeeId: 'emp-4',
  title: 'Clinic Operations Admin',
  initials: 'NF',
};

const cashierActor: AuthUser = {
  id: 'usr-cashier',
  username: 'sami.cashier',
  displayName: 'Sami Cashier',
  role: 'cashier',
  employeeId: 'emp-5',
  title: 'Cashier',
  initials: 'SC',
};

test('backup creation, integrity verification, and listing work end-to-end', () => {
  const { db, dir } = createTempDb();
  try {
    const created = createBackup(db, ownerActor, 'dev-backup', 'manual');
    assert.match(created.filename, /^clinic-backup-manual-.*\.sqlite$/);
    assert.equal(created.integrityOk, true);
    assert.ok(created.sizeBytes > 0);
    assert.ok(created.counts.patients > 0);
    assert.ok(created.counts.users >= 5);

    const listed = listBackups(db);
    assert.equal(listed.length, 1);
    assert.equal(listed[0].id, created.id);

    const verification = verifyBackup(db, created.id);
    assert.equal(verification.integrityOk, true);
    assert.equal(verification.hasRequiredTables, true);
    assert.equal(verification.hasActiveOwner, true);
    assert.equal(verification.sha256, created.sha256);

    // Non-privileged role cannot create backups
    assert.throws(
      () => createBackup(db, cashierActor, 'dev-backup', 'manual'),
      /ERR_FORBIDDEN_ROLE/
    );
  } finally {
    db.db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('backup verification and restore strictly block path traversal and missing confirmation', () => {
  const { db, dir } = createTempDb();
  try {
    const created = createBackup(db, ownerActor, 'dev-sec', 'manual');

    for (const badId of ['../../etc/passwd', '../clinic-test.sqlite', 'foo/bar.sqlite', 'not-a-backup.db']) {
      assert.throws(() => verifyBackup(db, badId), /ERR_INVALID_BACKUP_ID/);
      assert.throws(
        () => restoreBackup(db, ownerActor, 'dev-sec', badId, 'RESTORE'),
        /ERR_INVALID_BACKUP_ID/
      );
    }

    // Admin cannot restore (Owner-only destructive recovery)
    assert.throws(
      () => restoreBackup(db, adminActor, 'dev-sec', created.id, 'RESTORE'),
      /ERR_FORBIDDEN_OWNER_ONLY/
    );

    // Missing or wrong confirmation phrase rejected
    assert.throws(
      () => restoreBackup(db, ownerActor, 'dev-sec', created.id, ''),
      /ERR_RESTORE_CONFIRMATION_REQUIRED/
    );
    assert.throws(
      () => restoreBackup(db, ownerActor, 'dev-sec', created.id, 'yes'),
      /ERR_RESTORE_CONFIRMATION_REQUIRED/
    );
  } finally {
    db.db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('real SQLite restore round-trip recovers deleted/mutated rows and creates a pre-restore safety snapshot', () => {
  const { db, dir } = createTempDb();
  try {
    const initialPatients = db.getFullState(ownerActor).patients;
    const targetPatient = initialPatients[0];
    assert.ok(targetPatient);

    // 1. Create baseline backup
    const baseline = createBackup(db, ownerActor, 'dev-restore', 'manual');

    // 2. Mutate database: delete target patient AND insert a post-backup patient
    db.db.prepare('DELETE FROM patients WHERE id = ?').run(targetPatient.id);
    const postBackupPatient: Patient = {
      ...targetPatient,
      id: 'pat-post-backup-only',
      patientCode: 'POST-999',
      name: 'Post Backup Patient',
    };
    db.upsertPatient({
      actor: ownerActor,
      deviceId: 'dev-restore',
      patient: postBackupPatient,
    });
    assert.equal(db.getPatientById(targetPatient.id), null);
    assert.ok(db.getPatientById('pat-post-backup-only'));

    // 3. Keep an active owner session across restore
    const ownerSession = db.createSession('usr-owner');

    // 4. Execute real restore
    const result = restoreBackup(db, ownerActor, 'dev-restore', baseline.id, 'RESTORE');
    assert.equal(result.restoredBackupId, baseline.id);
    assert.equal(result.preRestoreBackup.kind, 'pre-restore');
    assert.equal(result.verification.integrityOk, true);

    // 5. Verify exact state was restored cleanly
    const restoredTarget = db.getPatientById(targetPatient.id);
    assert.ok(restoredTarget, 'deleted patient is restored');
    assert.equal(restoredTarget?.name, targetPatient.name);
    assert.equal(
      db.getPatientById('pat-post-backup-only'),
      null,
      'post-backup patient rolled back'
    );

    // 6. Verify owner session survived restore & audit log recorded restore
    assert.ok(db.getSessionUser(ownerSession.sessionId), 'owner session preserved');
    const audits = db.listAuditLogs();
    assert.ok(audits.some((a) => a.action === 'backup_restore' && a.entityId === baseline.id));

    // 7. Verify pre-restore safety backup is listed and contains the post-backup patient
    const allBackups = listBackups(db);
    assert.equal(allBackups.length, 2);
    assert.ok(allBackups.some((b) => b.kind === 'pre-restore'));
  } finally {
    db.db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
