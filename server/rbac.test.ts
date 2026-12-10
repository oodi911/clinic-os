import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ClinicDatabase } from './database';
import type { AuthUser, PendingSyncOperation } from '../src/types/clinic';

function createTempDbPath(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `clinic-os-${prefix}-`));
  return path.join(dir, 'test.sqlite');
}

function cleanupTempDb(dbPath: string): void {
  fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
}

function makeActor(
  role: AuthUser['role'],
  employeeId?: string
): AuthUser {
  return {
    id: `usr-test-${role}`,
    username: `test.${role}`,
    role,
    displayName: `Test ${role}`,
    employeeId,
    therapistId: role === 'therapist' ? 'ther-2' : undefined,
    title: role,
    initials: role.slice(0, 2).toUpperCase(),
  };
}

function makeOp(
  operationId: string,
  entityType: PendingSyncOperation['entityType'],
  entityId: string,
  operationType: PendingSyncOperation['operationType'],
  payload: unknown,
  deviceId = 'dev-1'
): PendingSyncOperation {
  return {
    operationId,
    idempotencyKey: `idem-${operationId}`,
    entityType,
    entityId,
    operationType,
    payload,
    createdAt: new Date().toISOString(),
    deviceId,
    status: 'pending',
    retryCount: 0,
  };
}

test('additive users.role migration widens 4-role CHECK constraint to include cashier without losing rows', () => {
  const dbPath = createTempDbPath('migration');
  try {
    // Seed a legacy 4-role database matching pre-migration state
    const legacy = new DatabaseSync(dbPath);
    legacy.exec(`
      CREATE TABLE schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO schema_meta (key, value) VALUES
        ('seeded_v1', 'true'),
        ('migrated_v2_admin_role', 'true');
      CREATE TABLE users (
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
      INSERT INTO users VALUES
        ('usr-owner', 'clara.chen', 'hash1', 'owner', 'Dr. Clara Chen', 'emp-3', 'ther-1', 'Owner', 'CC', NULL),
        ('usr-reception', 'layla.hassan', 'hash2', 'receptionist', 'Layla Hassan', 'emp-1', NULL, 'Receptionist', 'LH', NULL);
    `);
    legacy.close();

    // Opening via ClinicDatabase must migrate cleanly while preserving every existing row & password hash
    const migrated = new ClinicDatabase(dbPath);
    const preserved = migrated.db
      .prepare('SELECT id, username, role, password_hash FROM users WHERE id IN (?, ?) ORDER BY id')
      .all('usr-owner', 'usr-reception') as Array<{
      id: string;
      username: string;
      role: string;
      password_hash: string;
    }>;
    assert.equal(preserved.length, 2);
    assert.deepEqual(
      preserved.map((u) => `${u.username}:${u.role}:${u.password_hash}`),
      ['clara.chen:owner:hash1', 'layla.hassan:receptionist:hash2']
    );

    // Inserting a dedicated 'cashier' user now succeeds against the widened CHECK constraint
    migrated.db
      .prepare(
        `INSERT INTO users (id, username, password_hash, role, display_name, employee_id, therapist_id, title, initials, avatar_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        'usr-cashier',
        'sami.cashier',
        'hash3',
        'cashier',
        'Sami Cashier',
        'emp-5',
        null,
        'Clinic Cashier',
        'SC',
        null
      );

    const cashierRow = migrated.db
      .prepare('SELECT role FROM users WHERE id = ?')
      .get('usr-cashier') as { role: string } | undefined;
    assert.equal(cashierRow?.role, 'cashier');

    const metaRow = migrated.db
      .prepare('SELECT value FROM schema_meta WHERE key = ?')
      .get('migrated_v3_cashier_role') as { value: string } | undefined;
    assert.equal(metaRow?.value, 'true');

    migrated.db.close();
  } finally {
    cleanupTempDb(dbPath);
  }
});

test('getFullState enforces server-side data isolation across owner, admin, cashier, receptionist, and therapist', () => {
  const dbPath = createTempDbPath('state-rbac');
  try {
    const db = new ClinicDatabase(dbPath);

    const ownerState = db.getFullState('owner', 'emp-3');
    assert.ok(ownerState.invoices.length > 0);
    assert.ok(ownerState.plans.length > 0);
    assert.ok(ownerState.custodyAccounts.length > 1);

    const adminState = db.getFullState('admin', 'emp-4');
    assert.ok(adminState.invoices.length > 0);
    assert.ok(adminState.plans.length > 0);

    const receptionistState = db.getFullState('receptionist', 'emp-1');
    assert.ok(receptionistState.invoices.length > 0);
    assert.equal(receptionistState.plans.length, 0, 'receptionist receives no clinical treatment plans');
    assert.equal(receptionistState.patients[0]?.diagnosis, '', 'receptionist receives redacted patient clinical fields');
    assert.equal(receptionistState.technicalIssues.length, 0);

    // Dedicated cashier: gets billing data + OWN custody drawer only, ZERO clinical EMR/audit/monitoring
    const cashierState = db.getFullState('cashier', 'emp-1');
    assert.ok(cashierState.invoices.length > 0, 'cashier receives invoices for checkout');
    assert.ok(cashierState.transactions.length > 0, 'cashier receives payment transactions');
    assert.ok(cashierState.custodyAccounts.length > 0, 'cashier receives own drawer');
    assert.equal(
      cashierState.custodyAccounts.every((acc) => acc.employeeId === 'emp-1'),
      true,
      'cashier only sees own custody drawers'
    );
    assert.equal(cashierState.plans.length, 0, 'cashier receives no treatment plans');
    assert.equal(cashierState.planVersions.length, 0, 'cashier receives no plan versions');
    assert.equal(cashierState.bodyAnnotations.length, 0, 'cashier receives no body annotations');
    assert.equal(cashierState.attachments.length, 0, 'cashier receives no medical attachments');
    assert.equal(cashierState.auditLogs.length, 0, 'cashier receives no clinic-wide audit logs');
    assert.equal(cashierState.technicalIssues.length, 0, 'cashier receives no monitoring issues');

    // Therapist: gets assigned clinical EMR only, ZERO billing/custody/audit/monitoring
    const planPatient = ownerState.patients.find(
      (patient) => patient.id === ownerState.plans[0]?.patientId && patient.treatingTherapistId
    );
    const sampleTherapistId = planPatient?.treatingTherapistId ?? 'ther-1';
    const therapistState = db.getFullState('therapist', null, sampleTherapistId);
    assert.ok(therapistState.plans.length > 0);
    assert.equal(
      therapistState.plans.every((plan) => {
        const linkedPatient = ownerState.patients.find((p) => p.id === plan.patientId);
        return linkedPatient?.treatingTherapistId === sampleTherapistId;
      }),
      true,
      'therapist only receives assigned treatment plans'
    );
    assert.equal(therapistState.invoices.length, 0);
    assert.equal(therapistState.transactions.length, 0);
    assert.equal(therapistState.custodyAccounts.length, 0);
    assert.equal(therapistState.handovers.length, 0);
    assert.equal(therapistState.auditLogs.length, 0);
    assert.equal(therapistState.technicalIssues.length, 0);

    db.db.close();
  } finally {
    cleanupTempDb(dbPath);
  }
});

test('pushSyncOperations enforces server-side RBAC for cashier, therapist, receptionist, admin, and owner', () => {
  const dbPath = createTempDbPath('sync-rbac');
  try {
    const db = new ClinicDatabase(dbPath);
    const cashier = makeActor('cashier', 'emp-1');
    const therapist = makeActor('therapist');
    const receptionist = makeActor('receptionist', 'emp-1');
    const owner = makeActor('owner', 'emp-3');

    const cashierDeniedOps: PendingSyncOperation[] = [
      makeOp('op-c-patient', 'patient', 'pat-99', 'update', { id: 'pat-99' }),
      makeOp('op-c-appt', 'appointment', 'apt-99', 'create', { id: 'apt-99' }),
      makeOp('op-c-plan', 'treatment_plan', 'plan-99', 'update', { id: 'plan-99' }),
      makeOp('op-c-refund', 'payment', 'tx-rfd-1', 'create', {
        transaction: {
          id: 'tx-rfd-1',
          type: 'Refund',
          invoiceId: 'inv-1',
          patientId: 'pat-1',
          amount: 50,
          refundChannel: 'Cash',
        },
      }),
      makeOp('op-c-close', 'cash_custody', 'cust-1', 'update', {
        account: {
          id: 'cust-1',
          status: 'Closed',
          actualCountedCash: 100,
        },
      }),
      makeOp('op-c-settings', 'clinic_settings', 'clinic_default', 'update', {
        settings: { activeCurrency: 'USD' },
      }),
      makeOp('op-c-pm', 'payment_method', 'pm-1', 'update', { id: 'pm-1' }),
    ];

    const cashierResults = db.pushSyncOperations({
      actor: cashier,
      deviceId: 'dev-1',
      operations: cashierDeniedOps.map((op) => ({ ...op, actorUserId: cashier.id })),
    });
    assert.equal(cashierResults.length, cashierDeniedOps.length);
    for (const r of cashierResults) {
      assert.equal(r.status, 'rejected', `expected ${r.operationId} to be rejected for cashier`);
      assert.ok(r.error?.startsWith('ERR_FORBIDDEN'), `expected forbidden error for ${r.operationId}`);
    }

    // Therapist denied financial sync ops
    const therapistResults = db.pushSyncOperations({
      actor: therapist,
      deviceId: 'dev-2',
      operations: [
        { ...makeOp('op-t-pay', 'payment', 'tx-t-1', 'create', { id: 'tx-t-1' }, 'dev-2'), actorUserId: therapist.id },
      ],
    });
    assert.equal(therapistResults[0]?.status, 'rejected');
    assert.equal(therapistResults[0]?.error, 'ERR_FORBIDDEN_ROLE');

    // Appointment forceOverride is blocked for receptionist (conflict still triggers)
    const seededAppt = db.getFullState('owner').appointments[0];
    assert.ok(seededAppt, 'seeded appointment exists');
    const recOverrideRes = db.pushSyncOperations({
      actor: receptionist,
      deviceId: 'dev-other',
      operations: [
        {
          ...makeOp(
          'op-r-override',
          'appointment',
          'apt-conflict-test',
          'create',
          {
            forceOverride: true,
            appointment: {
              ...seededAppt,
              id: 'apt-conflict-test',
              patientId: 'pat-conflict',
            },
          },
          'dev-other'
          ),
          actorUserId: receptionist.id,
        },
      ],
    });
    assert.equal(
      recOverrideRes[0]?.status,
      'conflict',
      'receptionist cannot bypass appointment conflict with forceOverride'
    );

    // Owner CAN apply authorized forceOverride
    const ownerOverrideRes = db.pushSyncOperations({
      actor: owner,
      deviceId: 'dev-owner',
      operations: [
        {
          ...makeOp(
          'op-o-override',
          'appointment',
          'apt-owner-override',
          'create',
          {
            forceOverride: true,
            appointment: {
              ...seededAppt,
              id: 'apt-owner-override',
              patientId: 'pat-override',
            },
          },
          'dev-owner'
          ),
          actorUserId: owner.id,
        },
      ],
    });
    assert.equal(ownerOverrideRes[0]?.status, 'synced');

    db.db.close();
  } finally {
    cleanupTempDb(dbPath);
  }
});

test('recordHandoverAtomic enforces drawer ownership and rejects self-handover for cashier and receptionist', () => {
  const dbPath = createTempDbPath('handover-rbac');
  try {
    const db = new ClinicDatabase(dbPath);
    const cashierEmp1 = makeActor('cashier', 'emp-1');

    // Open an EGP drawer for emp-1 and emp-2
    const now = new Date().toISOString();
    const drawerEmp1 = {
      id: 'cust-egp-1',
      employeeId: 'emp-1',
      employeeName: 'Cashier One',
      role: 'Cashier',
      date: now.slice(0, 10),
      currency: 'EGP',
      openingBalance: 1000,
      cashCollections: 500,
      cashRefunds: 0,
      cashReceivedFromHandover: 0,
      cashHandedOver: 0,
      actualCountedCash: null,
      status: 'Open',
    };
    const drawerEmp2 = {
      ...drawerEmp1,
      id: 'cust-egp-2',
      employeeId: 'emp-2',
      employeeName: 'Desk Two',
    };
    db.db
      .prepare('INSERT INTO cash_custody_accounts (id, json, updated_at) VALUES (?, ?, ?)')
      .run(drawerEmp1.id, JSON.stringify(drawerEmp1), now);
    db.db
      .prepare('INSERT INTO cash_custody_accounts (id, json, updated_at) VALUES (?, ?, ?)')
      .run(drawerEmp2.id, JSON.stringify(drawerEmp2), now);

    // 1. Cashier emp-1 attempting to debit emp-2's drawer MUST fail with ERR_FORBIDDEN_DRAWER_OWNERSHIP
    assert.throws(
      () =>
        db.recordHandoverAtomic({
          actor: cashierEmp1,
          deviceId: 'dev-1',
          idempotencyKey: 'idem-ho-forbid',
          handover: {
            id: 'ho-forbid',
            fromEmployeeId: 'emp-2',
            fromEmployeeName: 'Desk Two',
            toEmployeeId: 'emp-3',
            toEmployeeName: 'Dr. Clara Chen',
            currency: 'EGP',
            amount: 200,
            expectedAmount: 200,
            actualAmount: 200,
            variance: 0,
            date: now.slice(0, 10),
            timestamp: '12:00',
            notes: 'Unauthorized cross-drawer attempt',
          },
        }),
      /ERR_FORBIDDEN_DRAWER_OWNERSHIP/
    );

    // 2. Cashier emp-1 attempting self-handover MUST fail with ERR_INVALID_SELF_HANDOVER
    assert.throws(
      () =>
        db.recordHandoverAtomic({
          actor: cashierEmp1,
          deviceId: 'dev-1',
          idempotencyKey: 'idem-ho-self',
          handover: {
            id: 'ho-self',
            fromEmployeeId: 'emp-1',
            fromEmployeeName: 'Cashier One',
            toEmployeeId: 'emp-1',
            toEmployeeName: 'Cashier One',
            currency: 'EGP',
            amount: 100,
            expectedAmount: 100,
            actualAmount: 100,
            variance: 0,
            date: now.slice(0, 10),
            timestamp: '12:05',
            notes: 'Self handover',
          },
        }),
      /ERR_INVALID_SELF_HANDOVER/
    );

    // 3. Cashier emp-1 handing over from OWN drawer to emp-2 succeeds cleanly
    const ok = db.recordHandoverAtomic({
      actor: cashierEmp1,
      deviceId: 'dev-1',
      idempotencyKey: 'idem-ho-valid',
      handover: {
        id: 'ho-valid',
        fromEmployeeId: 'emp-1',
        fromEmployeeName: 'Cashier One',
        toEmployeeId: 'emp-2',
        toEmployeeName: 'Desk Two',
        currency: 'EGP',
        amount: 300,
        expectedAmount: 300,
        actualAmount: 300,
        variance: 0,
        date: now.slice(0, 10),
        timestamp: '12:10',
        notes: 'Shift transfer',
      },
    });
    assert.equal(ok.duplicate, false);
    assert.equal(ok.updatedAccounts.length, 2);

    // 4. A doctor can receive custody without opening an operational cashier drawer.
    // The system creates a separate recipient custody ledger and debits the source atomically.
    const directDoctorHandover = db.recordHandoverAtomic({
      actor: cashierEmp1,
      deviceId: 'dev-1',
      idempotencyKey: 'idem-ho-no-target-drawer',
      handover: {
        id: 'ho-no-target-drawer',
        fromEmployeeId: 'emp-1',
        fromEmployeeName: 'Cashier One',
        toEmployeeId: 'emp-3',
        toEmployeeName: 'Doctor Three',
        currency: 'EGP',
        amount: 100,
        expectedAmount: 100,
        actualAmount: 100,
        variance: 0,
        date: now.slice(0, 10),
        timestamp: '12:15',
        notes: 'Direct doctor custody receipt',
      },
    });
    assert.equal(directDoctorHandover.duplicate, false);
    const doctorCustody = directDoctorHandover.updatedAccounts.find(
      (account) => account.employeeId === 'emp-3'
    );
    assert.ok(doctorCustody, 'doctor receives an independent custody ledger');
    assert.equal(doctorCustody.openingBalance, 0);
    assert.equal(doctorCustody.cashReceivedFromHandover, 100);
    assert.equal(doctorCustody.role, 'Doctor custody recipient');
    const sourceAfterDirectHandover = JSON.parse(
      (db.db.prepare('SELECT json FROM cash_custody_accounts WHERE id = ?').get('cust-egp-1') as { json: string }).json
    );
    assert.equal(sourceAfterDirectHandover.cashHandedOver, 100, 'the source drawer used for the direct doctor handover is debited by the exact handover amount');
    assert.equal(
      (db.db.prepare('SELECT COUNT(*) AS count FROM cash_handovers WHERE id = ?').get('ho-no-target-drawer') as { count: number }).count,
      1
    );

    db.db.close();
  } finally {
    cleanupTempDb(dbPath);
  }
});


test('cashier sync can only open a cash drawer assigned to the authenticated employee', () => {
  const dbPath = createTempDbPath('cashier-drawer-owner');
  try {
    const db = new ClinicDatabase(dbPath);
    const cashier = makeActor('cashier', 'emp-cashier');
    const makeDrawerOp = (operationId: string, employeeId: string): PendingSyncOperation => ({
      ...makeOp(operationId, 'cash_custody', 'cust-' + operationId, 'create', {
        account: {
          id: 'cust-' + operationId,
          employeeId,
          employeeName: 'Cashier',
          role: 'Cashier',
          date: new Date().toISOString().slice(0, 10),
          currency: 'EGP',
          openingBalance: 500,
          cashCollections: 0,
          cashRefunds: 0,
          cashReceivedFromHandover: 0,
          cashHandedOver: 0,
          actualCountedCash: null,
          status: 'Open',
        },
      }),
      actorUserId: cashier.id,
    });
    const denied = db.pushSyncOperations({ actor: cashier, deviceId: 'dev-cashier', operations: [makeDrawerOp('op-other-drawer', 'emp-other')] });
    assert.equal(denied[0]?.status, 'rejected');
    assert.equal(denied[0]?.error, 'ERR_FORBIDDEN_DRAWER_OWNERSHIP');
    assert.equal((db.db.prepare('SELECT COUNT(*) AS count FROM cash_custody_accounts WHERE id = ?').get('cust-op-other-drawer') as { count: number }).count, 0);
    const allowed = db.pushSyncOperations({ actor: cashier, deviceId: 'dev-cashier', operations: [makeDrawerOp('op-own-drawer', 'emp-cashier')] });
    assert.equal(allowed[0]?.status, 'synced');
    assert.equal((db.db.prepare('SELECT COUNT(*) AS count FROM cash_custody_accounts WHERE id = ?').get('cust-op-own-drawer') as { count: number }).count, 1);
    db.db.close();
  } finally {
    cleanupTempDb(dbPath);
  }
});
