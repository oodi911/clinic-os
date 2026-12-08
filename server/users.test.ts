import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ClinicDatabase, verifyPassword } from './database';
import type { AuthUser, UserRole } from '../src/types/clinic';

function createTempDbPath(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `clinic-os-${prefix}-`));
  return path.join(dir, 'test.sqlite');
}

function cleanupTempDb(dbPath: string): void {
  fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
}

function makeActor(
  role: UserRole,
  id = `usr-test-${role}`,
  displayName = `Test ${role}`
): AuthUser {
  return {
    id,
    username: `test.${role}`,
    role,
    displayName,
    employeeId: role === 'therapist' ? undefined : `emp-test-${role}`,
    therapistId: role === 'therapist' ? 'ther-2' : undefined,
    title: role,
    initials: role.slice(0, 2).toUpperCase(),
  };
}

test('additive users migration adds is_active/created_at/updated_at while preserving all 5 existing accounts and roles', () => {
  const dbPath = createTempDbPath('users-migration');
  try {
    // Seed a pre-Substage-3 10-column users table with the exact 5 clinic staff accounts
    const legacy = new DatabaseSync(dbPath);
    legacy.exec(`
      CREATE TABLE schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO schema_meta (key, value) VALUES
        ('seeded_v1', 'true'),
        ('migrated_v2_admin_role', 'true'),
        ('migrated_v3_cashier_role', 'true');
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('owner', 'admin', 'cashier', 'receptionist', 'therapist')),
        display_name TEXT NOT NULL,
        employee_id TEXT,
        therapist_id TEXT,
        title TEXT NOT NULL,
        initials TEXT NOT NULL,
        avatar_url TEXT
      );
      INSERT INTO users VALUES
        ('usr-owner', 'clara.chen', 'hash-owner', 'owner', 'Dr. Clara Chen', 'emp-3', 'ther-1', 'Clinic Owner', 'CC', NULL),
        ('usr-admin', 'nadia.admin', 'hash-admin', 'admin', 'Nadia Al-Mansoor', 'emp-4', NULL, 'Clinic Administrator', 'NA', NULL),
        ('usr-reception', 'layla.hassan', 'hash-layla', 'receptionist', 'Layla Hassan', 'emp-1', NULL, 'Lead Receptionist', 'LH', NULL),
        ('usr-reception-evening', 'omar.mansoor', 'hash-omar', 'receptionist', 'Omar Mansoor', 'emp-2', NULL, 'Evening Front Desk', 'OM', NULL),
        ('usr-therapist', 'alex.bennett', 'hash-alex', 'therapist', 'Dr. Alex Bennett', NULL, 'ther-2', 'Senior Therapist', 'AB', NULL);
    `);
    legacy.close();

    const db = new ClinicDatabase(dbPath);

    const cols = db.db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
    const colNames = new Set(cols.map((c) => c.name));
    assert.ok(colNames.has('is_active'), 'is_active column added');
    assert.ok(colNames.has('created_at'), 'created_at column added');
    assert.ok(colNames.has('updated_at'), 'updated_at column added');

    const staff = db.listStaffUsers();
    assert.equal(staff.length, 5);
    const byUsername = new Map(staff.map((u) => [u.username, u]));
    assert.equal(byUsername.get('clara.chen')?.role, 'owner');
    assert.equal(byUsername.get('nadia.admin')?.role, 'admin');
    assert.equal(byUsername.get('layla.hassan')?.role, 'receptionist');
    assert.equal(byUsername.get('omar.mansoor')?.role, 'receptionist');
    assert.equal(byUsername.get('alex.bennett')?.role, 'therapist');
    assert.ok(staff.every((u) => u.isActive === true), 'all preserved staff default to active');

    const metaRow = db.db
      .prepare('SELECT value FROM schema_meta WHERE key = ?')
      .get('migrated_v4_users_active') as { value: string } | undefined;
    assert.equal(metaRow?.value, 'true');

    db.db.close();
  } finally {
    cleanupTempDb(dbPath);
  }
});

test('staff management RBAC enforces Owner vs Admin boundaries and denies cashier/receptionist/therapist', () => {
  const dbPath = createTempDbPath('users-rbac');
  try {
    const db = new ClinicDatabase(dbPath);
    const owner = makeActor('owner', 'usr-owner', 'Dr. Clara Chen');
    const admin = makeActor('admin', 'usr-admin', 'Nadia Al-Mansoor');
    const cashier = makeActor('cashier', 'usr-cashier-1', 'Sami Cashier');
    const receptionist = makeActor('receptionist', 'usr-reception', 'Layla Hassan');
    const therapist = makeActor('therapist', 'usr-therapist', 'Dr. Alex Bennett');

    // Non-privileged roles cannot create, update, toggle status, or reset passwords
    for (const actor of [cashier, receptionist, therapist]) {
      assert.throws(
        () =>
          db.createStaffUserAtomic({
            actor,
            deviceId: 'dev-1',
            username: `unauth.${actor.role}`,
            password: 'StrongPassword1!',
            displayName: 'Unauthorized User',
            role: 'cashier',
            title: 'Cashier',
          }),
        /ERR_FORBIDDEN_ROLE/
      );
      assert.throws(
        () =>
          db.updateStaffUserAtomic({
            actor,
            deviceId: 'dev-1',
            userId: 'usr-reception',
            title: 'Hacked Title',
          }),
        /ERR_FORBIDDEN_ROLE/
      );
      assert.throws(
        () =>
          db.setStaffUserActiveAtomic({
            actor,
            deviceId: 'dev-1',
            userId: 'usr-reception',
            isActive: false,
          }),
        /ERR_FORBIDDEN_ROLE/
      );
      assert.throws(
        () =>
          db.resetStaffPasswordAtomic({
            actor,
            deviceId: 'dev-1',
            userId: 'usr-reception',
            newPassword: 'NewPassword123!',
          }),
        /ERR_FORBIDDEN_ROLE/
      );
    }

    // Admin CAN create a dedicated cashier account
    const createdCashier = db.createStaffUserAtomic({
      actor: admin,
      deviceId: 'dev-admin',
      username: 'sami.cashier',
      password: 'CashierPass2026!',
      displayName: 'Sami Farouk',
      role: 'cashier',
      title: 'Lead Clinic Cashier',
    });
    assert.equal(createdCashier.username, 'sami.cashier');
    assert.equal(createdCashier.role, 'cashier');
    assert.equal(createdCashier.isActive, true);
    assert.ok(createdCashier.employeeId, 'cashier receives custody employeeId');

    // Admin CANNOT create an owner account
    assert.throws(
      () =>
        db.createStaffUserAtomic({
          actor: admin,
          deviceId: 'dev-admin',
          username: 'rogue.owner',
          password: 'OwnerPass2026!',
          displayName: 'Rogue Owner',
          role: 'owner',
          title: 'Owner',
        }),
      /ERR_FORBIDDEN_OWNER_ONLY/
    );

    // Admin CANNOT promote an existing staff member to owner
    assert.throws(
      () =>
        db.updateStaffUserAtomic({
          actor: admin,
          deviceId: 'dev-admin',
          userId: createdCashier.id,
          role: 'owner',
        }),
      /ERR_FORBIDDEN_OWNER_ONLY/
    );

    // Admin CANNOT edit, deactivate, or reset password for an existing owner
    assert.throws(
      () =>
        db.updateStaffUserAtomic({
          actor: admin,
          deviceId: 'dev-admin',
          userId: 'usr-owner',
          title: 'Altered By Admin',
        }),
      /ERR_FORBIDDEN_OWNER_ONLY/
    );
    assert.throws(
      () =>
        db.setStaffUserActiveAtomic({
          actor: admin,
          deviceId: 'dev-admin',
          userId: 'usr-owner',
          isActive: false,
        }),
      /ERR_FORBIDDEN_OWNER_ONLY/
    );
    assert.throws(
      () =>
        db.resetStaffPasswordAtomic({
          actor: admin,
          deviceId: 'dev-admin',
          userId: 'usr-owner',
          newPassword: 'AdminResetAttempt1!',
        }),
      /ERR_FORBIDDEN_OWNER_ONLY/
    );

    // Admin CAN update role between non-owner roles (e.g., cashier -> receptionist -> cashier)
    const updatedToReception = db.updateStaffUserAtomic({
      actor: admin,
      deviceId: 'dev-admin',
      userId: createdCashier.id,
      role: 'receptionist',
      title: 'Front Desk Specialist',
    });
    assert.equal(updatedToReception.role, 'receptionist');
    assert.equal(updatedToReception.title, 'Front Desk Specialist');

    // Owner CAN create a second owner and manage all 5 roles
    const secondOwner = db.createStaffUserAtomic({
      actor: owner,
      deviceId: 'dev-owner',
      username: 'tariq.partner',
      password: 'PartnerOwner2026!',
      displayName: 'Dr. Tariq Partner',
      role: 'owner',
      title: 'Managing Partner',
    });
    assert.equal(secondOwner.role, 'owner');
    assert.equal(db.countActiveOwners(), 2);

    db.db.close();
  } finally {
    cleanupTempDb(dbPath);
  }
});

test('validation rejects invalid usernames, weak passwords, invalid roles, and case-insensitive duplicates', () => {
  const dbPath = createTempDbPath('users-validation');
  try {
    const db = new ClinicDatabase(dbPath);
    const owner = makeActor('owner', 'usr-owner', 'Dr. Clara Chen');

    // Invalid username formats
    for (const badUsername of ['ab', 'has space', 'bad@user', '../escape']) {
      assert.throws(
        () =>
          db.createStaffUserAtomic({
            actor: owner,
            deviceId: 'dev-1',
            username: badUsername,
            password: 'ValidPassword123!',
            displayName: 'Valid Name',
            role: 'cashier',
            title: 'Cashier',
          }),
        /ERR_INVALID_USERNAME/,
        `expected ERR_INVALID_USERNAME for ${badUsername}`
      );
    }

    // Weak passwords
    for (const weakPass of ['1234567', '        ', 'a'.repeat(129)]) {
      assert.throws(
        () =>
          db.createStaffUserAtomic({
            actor: owner,
            deviceId: 'dev-1',
            username: 'valid.user',
            password: weakPass,
            displayName: 'Valid Name',
            role: 'cashier',
            title: 'Cashier',
          }),
        /ERR_WEAK_PASSWORD/
      );
    }

    // Invalid role
    assert.throws(
      () =>
        db.createStaffUserAtomic({
          actor: owner,
          deviceId: 'dev-1',
          username: 'valid.user',
          password: 'ValidPassword123!',
          displayName: 'Valid Name',
          role: 'superadmin' as UserRole,
          title: 'Cashier',
        }),
      /ERR_INVALID_ROLE/
    );

    // Invalid displayName & title
    assert.throws(
      () =>
        db.createStaffUserAtomic({
          actor: owner,
          deviceId: 'dev-1',
          username: 'valid.user',
          password: 'ValidPassword123!',
          displayName: 'X',
          role: 'cashier',
          title: 'Cashier',
        }),
      /ERR_INVALID_DISPLAY_NAME/
    );
    assert.throws(
      () =>
        db.createStaffUserAtomic({
          actor: owner,
          deviceId: 'dev-1',
          username: 'valid.user',
          password: 'ValidPassword123!',
          displayName: 'Valid Name',
          role: 'cashier',
          title: 'A',
        }),
      /ERR_INVALID_TITLE/
    );

    // Duplicate username (case-insensitive against seeded layla.hassan)
    assert.throws(
      () =>
        db.createStaffUserAtomic({
          actor: owner,
          deviceId: 'dev-1',
          username: 'LAYLA.HASSAN',
          password: 'ValidPassword123!',
          displayName: 'Duplicate Layla',
          role: 'cashier',
          title: 'Cashier',
        }),
      /ERR_DUPLICATE_USERNAME/
    );

    db.db.close();
  } finally {
    cleanupTempDb(dbPath);
  }
});

test('last-active-owner protection and self-deactivation prevention work reliably', () => {
  const dbPath = createTempDbPath('users-last-owner');
  try {
    const db = new ClinicDatabase(dbPath);
    const owner1 = makeActor('owner', 'usr-owner', 'Dr. Clara Chen');

    assert.equal(db.countActiveOwners(), 1);

    // Sole active owner cannot be demoted to admin
    assert.throws(
      () =>
        db.updateStaffUserAtomic({
          actor: owner1,
          deviceId: 'dev-1',
          userId: 'usr-owner',
          role: 'admin',
        }),
      /ERR_LAST_ACTIVE_OWNER/
    );

    // Actor cannot deactivate themselves
    assert.throws(
      () =>
        db.setStaffUserActiveAtomic({
          actor: owner1,
          deviceId: 'dev-1',
          userId: 'usr-owner',
          isActive: false,
        }),
      /ERR_CANNOT_DEACTIVATE_SELF/
    );

    // Create a second active owner
    const owner2Account = db.createStaffUserAtomic({
      actor: owner1,
      deviceId: 'dev-1',
      username: 'owner.two',
      password: 'SecondOwnerPass2026!',
      displayName: 'Dr. Second Owner',
      role: 'owner',
      title: 'Co-Owner',
    });
    const owner2 = makeActor('owner', owner2Account.id, owner2Account.displayName);
    assert.equal(db.countActiveOwners(), 2);

    // Owner 1 CAN deactivate Owner 2 while Owner 1 remains active
    const deactivated = db.setStaffUserActiveAtomic({
      actor: owner1,
      deviceId: 'dev-1',
      userId: owner2Account.id,
      isActive: false,
    });
    assert.equal(deactivated.isActive, false);
    assert.equal(db.countActiveOwners(), 1);

    // Now Owner 1 is again the sole active owner -> cannot be demoted
    assert.throws(
      () =>
        db.updateStaffUserAtomic({
          actor: owner1,
          deviceId: 'dev-1',
          userId: 'usr-owner',
          role: 'admin',
        }),
      /ERR_LAST_ACTIVE_OWNER/
    );

    // Even if Owner 2 (acting as owner) tried to deactivate Owner 1 while Owner 2 is inactive -> blocked by ERR_LAST_ACTIVE_OWNER
    assert.throws(
      () =>
        db.setStaffUserActiveAtomic({
          actor: owner2,
          deviceId: 'dev-2',
          userId: 'usr-owner',
          isActive: false,
        }),
      /ERR_LAST_ACTIVE_OWNER/
    );

    db.db.close();
  } finally {
    cleanupTempDb(dbPath);
  }
});

test('password hashing, password reset, session revocation, audit logs, and zero credential exposure', () => {
  const dbPath = createTempDbPath('users-security');
  try {
    const db = new ClinicDatabase(dbPath);
    const owner = makeActor('owner', 'usr-owner', 'Dr. Clara Chen');

    const initialSecret = 'InitialSecret#2026';
    const resetSecret = 'RotatedSecret#2027';

    // Create cashier with initialSecret
    const created = db.createStaffUserAtomic({
      actor: owner,
      deviceId: 'dev-sec',
      username: 'mina.cashier',
      password: initialSecret,
      displayName: 'Mina Adel',
      role: 'cashier',
      title: 'Evening Cashier',
    });

    // Returned API objects NEVER contain password or password_hash
    const createdJson = JSON.stringify(created);
    assert.equal('password_hash' in (created as unknown as Record<string, unknown>), false);
    assert.equal('passwordHash' in (created as unknown as Record<string, unknown>), false);
    assert.equal(createdJson.includes(initialSecret), false);

    const listJson = JSON.stringify(db.listStaffUsers());
    assert.equal(listJson.includes('password_hash'), false);
    assert.equal(listJson.includes(initialSecret), false);

    // Stored hash verifies with salted scrypt (<32-hex salt>:<128-hex derived key>) and is not plaintext
    const rawRow = db.getUserById(created.id)!;
    assert.notEqual(rawRow.password_hash, initialSecret);
    assert.match(rawRow.password_hash, /^[0-9a-f]{32}:[0-9a-f]{128}$/);
    assert.equal(verifyPassword(initialSecret, rawRow.password_hash), true);
    assert.equal(verifyPassword('WrongPassword1!', rawRow.password_hash), false);

    // Start an active session for the new cashier
    const cashierSession = db.createSession(created.id);
    assert.ok(db.getSessionUser(cashierSession.sessionId), 'session active before reset');

    // Reset password -> invalidates old password & immediately revokes active sessions
    const afterReset = db.resetStaffPasswordAtomic({
      actor: owner,
      deviceId: 'dev-sec',
      userId: created.id,
      newPassword: resetSecret,
    });
    assert.equal(JSON.stringify(afterReset).includes(resetSecret), false);
    assert.equal(db.getSessionUser(cashierSession.sessionId), null, 'session revoked on password reset');

    const rawAfterReset = db.getUserById(created.id)!;
    assert.notEqual(rawAfterReset.password_hash, rawRow.password_hash, 'new salt and hash generated');
    assert.equal(verifyPassword(initialSecret, rawAfterReset.password_hash), false);
    assert.equal(verifyPassword(resetSecret, rawAfterReset.password_hash), true);

    // Self-reset preserves current keepSessionId while revoking other sessions
    const ownerSessionA = db.createSession('usr-owner');
    const ownerSessionB = db.createSession('usr-owner');
    db.resetStaffPasswordAtomic({
      actor: owner,
      deviceId: 'dev-sec',
      userId: 'usr-owner',
      newPassword: 'OwnerRotated#2027',
      keepSessionId: ownerSessionA.sessionId,
    });
    assert.ok(db.getSessionUser(ownerSessionA.sessionId), 'current session kept on self-reset');
    assert.equal(db.getSessionUser(ownerSessionB.sessionId), null, 'other sessions revoked on self-reset');

    // Role change + Deactivation + Reactivation
    db.updateStaffUserAtomic({
      actor: owner,
      deviceId: 'dev-sec',
      userId: created.id,
      role: 'receptionist',
    });

    const newSession = db.createSession(created.id);
    assert.ok(db.getSessionUser(newSession.sessionId));

    db.setStaffUserActiveAtomic({
      actor: owner,
      deviceId: 'dev-sec',
      userId: created.id,
      isActive: false,
    });
    assert.equal(db.getSessionUser(newSession.sessionId), null, 'session revoked on deactivation');
    assert.equal(
      db.listDemoAccounts().some((u) => u.username === 'mina.cashier'),
      false,
      'deactivated account excluded from active login list'
    );

    db.setStaffUserActiveAtomic({
      actor: owner,
      deviceId: 'dev-sec',
      userId: created.id,
      isActive: true,
    });
    assert.equal(
      db.listDemoAccounts().some((u) => u.username === 'mina.cashier'),
      true,
      'reactivated account restored'
    );

    // Verify audit trail records all staff lifecycle events without leaking passwords or hashes
    const auditLogs = db.getFullState('owner').auditLogs.filter((a) => a.entityType === 'user');
    const actions = new Set(auditLogs.map((a) => a.action));
    assert.ok(actions.has('create'), 'audit log records user creation');
    assert.ok(actions.has('role_change'), 'audit log records role change');
    assert.ok(actions.has('password_reset'), 'audit log records password reset');
    assert.ok(actions.has('deactivate'), 'audit log records deactivation');
    assert.ok(actions.has('reactivate'), 'audit log records reactivation');

    const auditSerialized = JSON.stringify(auditLogs);
    assert.equal(auditSerialized.includes(initialSecret), false);
    assert.equal(auditSerialized.includes(resetSecret), false);
    assert.equal(auditSerialized.includes('OwnerRotated#2027'), false);
    assert.equal(auditSerialized.includes(rawRow.password_hash), false);
    assert.equal(auditSerialized.includes(rawAfterReset.password_hash), false);

    db.db.close();
  } finally {
    cleanupTempDb(dbPath);
  }
});
