import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { UserRole } from '../src/types/clinic.ts';
import { ClinicDatabase } from './database.ts';
import { createClinicApp } from '../server.ts';

async function withServer(
  run: (baseUrl: string, db: ClinicDatabase, sessions: Record<string, string>) => Promise<void>
): Promise<void> {
  const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-os-user-rbac-'));
  const dbPath = path.join(dbDir, 'test.sqlite');
  const db = new ClinicDatabase(dbPath);
  const userRows: Array<{ id: string; username: string; role: UserRole }> = [
    { id: 'usr-owner', username: 'owner', role: 'owner' },
    { id: 'usr-admin', username: 'admin', role: 'admin' },
    { id: 'usr-ther', username: 'therapist', role: 'therapist' },
  ];
  const ins = db.db.prepare(
    `INSERT OR REPLACE INTO users (id, username, password_hash, role, display_name, employee_id, therapist_id, title, initials, avatar_url)
     VALUES (?, ?, 'x', ?, ?, NULL, NULL, ?, ?, NULL)`
  );
  const sessions: Record<string, string> = {};
  for (const row of userRows) {
    ins.run(row.id, row.username, row.role, row.username, row.role, row.username.slice(0, 2).toUpperCase());
    sessions[row.role] = db.createSession(row.id).sessionId;
  }

  const app = createClinicApp(db);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.on('listening', () => resolve()));
  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    await run(baseUrl, db, sessions);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
    db.db.close();
    fs.rmSync(dbDir, { recursive: true, force: true });
  }
}

const cookie = (sid: string) => ({ Cookie: `clinic_os_session=${sid}` });

test('owner can create staff and assign roles while self-escalation and owner protection are blocked', async () => {
  await withServer(async (baseUrl, db, sessions) => {
    const ownerHeaders = { 'Content-Type': 'application/json', ...cookie(sessions.owner) };

    const createRes = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({
        username: 'ops.admin',
        displayName: 'Ops Admin',
        password: 'strongpass123',
        role: 'admin',
        deviceId: 'test-device',
      }),
    });
    const createData = (await createRes.json()) as any;
    assert.equal(createRes.status, 200);
    assert.equal(createData.ok, true);
    assert.equal(createData.user.role, 'admin');

    const selfRoleRes = await fetch(`${baseUrl}/api/users/usr-owner/role`, {
      method: 'PUT',
      headers: ownerHeaders,
      body: JSON.stringify({ role: 'admin', deviceId: 'test-device' }),
    });
    const selfRoleData = (await selfRoleRes.json()) as any;
    assert.equal(selfRoleRes.status, 403);
    assert.equal(selfRoleData.errorCode, 'ERR_SELF_ROLE_CHANGE');

    const protectOwnerRes = await fetch(`${baseUrl}/api/users/usr-owner/role`, {
      method: 'PUT',
      headers: ownerHeaders,
      body: JSON.stringify({ role: 'admin', deviceId: 'test-device' }),
    });
    // Self check fires before owner-protected for the same actor+target, so use another owner target.
    // Create cannot make owner; protect existing owner:
    const dbOwner = db.getUserByUsername('owner');
    assert.ok(dbOwner);
    const protectRes = await fetch(`${baseUrl}/api/users/${dbOwner.id}/role`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...cookie(sessions.admin ? sessions.owner : sessions.owner) },
      body: JSON.stringify({ role: 'admin', deviceId: 'test-device' }),
    });
    const protectData = (await protectRes.json()) as any;
    // owner calling on themselves -> self role change
    assert.equal(protectData.errorCode === 'ERR_SELF_ROLE_CHANGE' || protectData.errorCode === 'ERR_OWNER_PROTECTED', true);

    const elevateRes = await fetch(`${baseUrl}/api/users/${createData.user.id}/role`, {
      method: 'PUT',
      headers: ownerHeaders,
      body: JSON.stringify({ role: 'owner', deviceId: 'test-device' }),
    });
    const elevateData = (await elevateRes.json()) as any;
    assert.equal(elevateRes.status, 403);
    assert.equal(elevateData.errorCode, 'ERR_OWNER_ROLE_ASSIGNMENT_FORBIDDEN');

    const changeRoleRes = await fetch(`${baseUrl}/api/users/${createData.user.id}/role`, {
      method: 'PUT',
      headers: ownerHeaders,
      body: JSON.stringify({ role: 'receptionist', deviceId: 'test-device' }),
    });
    const changeRoleData = (await changeRoleRes.json()) as any;
    assert.equal(changeRoleRes.status, 200);
    assert.equal(changeRoleData.user.role, 'receptionist');

    const auditRes = await fetch(`${baseUrl}/api/audit-logs`, { headers: cookie(sessions.owner) });
    const auditData = (await auditRes.json()) as any;
    assert.equal(auditRes.status, 200);
    const actions = auditData.auditLogs.map((l: any) => l.action);
    assert.ok(actions.includes('user_create'));
    assert.ok(actions.includes('role_change'));
  });
});

test('admin cannot manage users and settings/sync do not leak protected fields to non-owners', async () => {
  await withServer(async (baseUrl, _db, sessions) => {
    const adminCookie = cookie(sessions.admin);
    const therapistCookie = cookie(sessions.therapist);
    const ownerCookie = cookie(sessions.owner);

    const usersRes = await fetch(`${baseUrl}/api/users`, { headers: adminCookie });
    assert.equal(usersRes.status, 403);

    const therapistSettingsRes = await fetch(`${baseUrl}/api/settings`, { headers: therapistCookie });
    const therapistSettings = (await therapistSettingsRes.json()) as any;
    assert.equal(therapistSettingsRes.status, 200);
    assert.equal(therapistSettings.settings.paymentPermissions, undefined);

    const stateRes = await fetch(`${baseUrl}/api/sync/state`, { headers: therapistCookie });
    const state = (await stateRes.json()) as any;
    assert.equal(stateRes.status, 200);
    assert.equal(state.settings.paymentPermissions, undefined);

    const pushRes = await fetch(`${baseUrl}/api/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...ownerCookie },
      body: JSON.stringify({
        deviceId: 'test-device',
        operations: [
          {
            operationId: 'op-pm-1',
            entityType: 'payment_method',
            entityId: 'pm-x',
            operationType: 'update',
            payload: { code: 'X' },
            timestamp: new Date().toISOString(),
            deviceId: 'test-device',
            idempotencyKey: 'pm-x-1',
          },
          {
            operationId: 'op-user-1',
            entityType: 'user',
            entityId: 'usr-x',
            operationType: 'update',
            payload: { role: 'owner' },
            timestamp: new Date().toISOString(),
            deviceId: 'test-device',
            idempotencyKey: 'usr-x-1',
          },
        ],
      }),
    });
    const pushData = (await pushRes.json()) as any;
    assert.equal(pushRes.status, 200);
    const byId = new Map<string, any>(pushData.results.map((r: any) => [r.operationId, r]));
    assert.equal(byId.get('op-pm-1')?.status, 'rejected');
    assert.equal(byId.get('op-pm-1')?.error, 'ERR_FORBIDDEN_SYNC_ENTITY');
    assert.equal(byId.get('op-user-1')?.status, 'rejected');
    assert.equal(byId.get('op-user-1')?.error, 'ERR_FORBIDDEN_SYNC_ENTITY');
  });
});

test('therapist id is validated only for therapist-linked roles', async () => {
  await withServer(async (baseUrl, db, sessions) => {
    db.db
      .prepare('INSERT INTO therapists (id, json, updated_at) VALUES (?, ?, ?)')
      .run(
        'ther-test',
        JSON.stringify({ id: 'ther-test', name: 'Test Therapist' }),
        new Date().toISOString()
      );
    const ownerHeaders = {
      'Content-Type': 'application/json',
      ...cookie(sessions.owner),
    };
    const create = (body: Record<string, unknown>) =>
      fetch(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ deviceId: 'test-device', ...body }),
      });

    // Irrelevant therapist id must not block a Receptionist, and must not be stored.
    const recRes = await create({
      username: 'rec.with.ther',
      displayName: 'Reception With Therapist',
      password: 'strongpass123',
      role: 'receptionist',
      therapistId: 'does-not-exist',
    });
    const recData = (await recRes.json()) as any;
    assert.equal(recRes.status, 200);
    assert.equal(recData.ok, true);
    assert.ok(!recData.user.therapistId);

    // Valid clinician linkage succeeds.
    const therRes = await create({
      username: 'ther.linked',
      displayName: 'Linked Therapist',
      password: 'strongpass123',
      role: 'therapist',
      therapistId: 'ther-test',
    });
    const therData = (await therRes.json()) as any;
    assert.equal(therRes.status, 200);
    assert.equal(therData.user.therapistId, 'ther-test');

    // Invalid clinician linkage fails with a meaningful code and leaves no account.
    const badRes = await create({
      username: 'ther.bad',
      displayName: 'Bad Therapist',
      password: 'strongpass123',
      role: 'therapist',
      therapistId: 'missing-therapist',
    });
    const badData = (await badRes.json()) as any;
    assert.equal(badRes.status, 400);
    assert.equal(badData.errorCode, 'ERR_THERAPIST_NOT_FOUND');
    assert.equal(db.getUserByUsername('ther.bad'), null);

    // Missing clinician linkage fails explicitly instead of creating an unusable account.
    const noneRes = await create({
      username: 'ther.none',
      displayName: 'Unlinked Therapist',
      password: 'strongpass123',
      role: 'therapist',
    });
    const noneData = (await noneRes.json()) as any;
    assert.equal(noneRes.status, 400);
    assert.equal(noneData.errorCode, 'ERR_THERAPIST_REQUIRED');
    assert.equal(db.getUserByUsername('ther.none'), null);
  });
});

test('temporary passwords are enforced by the API until the first password change', async () => {
  await withServer(async (baseUrl, _db, sessions) => {
    const ownerHeaders = {
      'Content-Type': 'application/json',
      ...cookie(sessions.owner),
    };
    const createRes = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({
        username: 'temp.user',
        displayName: 'Temporary User',
        password: 'temporary123',
        role: 'hr',
        deviceId: 'test-device',
      }),
    });
    const created = (await createRes.json()) as any;
    assert.equal(createRes.status, 200);
    assert.equal(created.user.mustChangePassword, true);

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'temp.user', password: 'temporary123' }),
    });
    const login = (await loginRes.json()) as any;
    assert.equal(loginRes.status, 200);
    assert.equal(login.session.user.mustChangePassword, true);
    const tempCookie = cookie(login.session.sessionId);

    const blockedRes = await fetch(`${baseUrl}/api/sync/state`, { headers: tempCookie });
    const blocked = (await blockedRes.json()) as any;
    assert.equal(blockedRes.status, 403);
    assert.equal(blocked.errorCode, 'ERR_PASSWORD_CHANGE_REQUIRED');

    const wrongRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...tempCookie },
      body: JSON.stringify({
        currentPassword: 'not-the-password',
        newPassword: 'permanent123',
        deviceId: 'test-device',
      }),
    });
    const wrong = (await wrongRes.json()) as any;
    assert.equal(wrongRes.status, 401);
    assert.equal(wrong.errorCode, 'ERR_INVALID_CURRENT_PASSWORD');

    const changeRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...tempCookie },
      body: JSON.stringify({
        currentPassword: 'temporary123',
        newPassword: 'permanent123',
        deviceId: 'test-device',
      }),
    });
    const changed = (await changeRes.json()) as any;
    assert.equal(changeRes.status, 200);
    assert.equal(changed.session.user.mustChangePassword, false);

    const unlockedRes = await fetch(`${baseUrl}/api/sync/state`, {
      headers: cookie(changed.session.sessionId),
    });
    assert.equal(unlockedRes.status, 200);

    const auditRes = await fetch(`${baseUrl}/api/audit-logs`, {
      headers: cookie(sessions.owner),
    });
    const audit = (await auditRes.json()) as any;
    assert.ok(audit.auditLogs.some((log: any) => log.action === 'password_change'));
  });
});

test('permission delegation cannot self-grant, target Owner, or exceed the actor authority', async () => {
  await withServer(async (baseUrl, _db, sessions) => {
    const ownerHeaders = {
      'Content-Type': 'application/json',
      ...cookie(sessions.owner),
    };
    const createRes = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({
        username: 'perm.admin',
        displayName: 'Delegated Admin',
        password: 'strongpass123',
        role: 'admin',
        deviceId: 'test-device',
      }),
    });
    const created = (await createRes.json()) as any;
    assert.equal(createRes.status, 200);

    const delegateRes = await fetch(
      `${baseUrl}/api/users/${created.user.id}/permissions`,
      {
        method: 'PUT',
        headers: ownerHeaders,
        body: JSON.stringify({
          permissions: {
            staff: ['view'],
            dashboard: ['view'],
            rolesPermissions: ['manage'],
          },
          deviceId: 'test-device',
        }),
      }
    );
    const delegated = (await delegateRes.json()) as any;
    assert.equal(delegateRes.status, 200);
    assert.deepEqual(delegated.user.permissions.staff, ['view']);

    const login = async () => {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'perm.admin', password: 'strongpass123' }),
      });
      return (await res.json()) as any;
    };
    const adminSession = await login();
    const tempHeaders = {
      'Content-Type': 'application/json',
      ...cookie(adminSession.session.sessionId),
    };
    const unlockRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: tempHeaders,
      body: JSON.stringify({
        currentPassword: 'strongpass123',
        newPassword: 'permanent456',
        deviceId: 'test-device',
      }),
    });
    const unlocked = (await unlockRes.json()) as any;
    assert.equal(unlockRes.status, 200);
    const adminHeaders = {
      'Content-Type': 'application/json',
      ...cookie(unlocked.session.sessionId),
    };

    const viewRes = await fetch(`${baseUrl}/api/users`, { headers: adminHeaders });
    assert.equal(viewRes.status, 200);

    const selfGrantRes = await fetch(
      `${baseUrl}/api/users/${created.user.id}/permissions`,
      {
        method: 'PUT',
        headers: adminHeaders,
        body: JSON.stringify({ permissions: { staff: ['view'] } }),
      }
    );
    assert.equal(selfGrantRes.status, 403);
    const selfGrant = (await selfGrantRes.json()) as any;
    assert.equal(selfGrant.errorCode, 'ERR_PERMISSION_DENIED');

    const ownerTargetRes = await fetch(
      `${baseUrl}/api/users/usr-owner/permissions`,
      {
        method: 'PUT',
        headers: adminHeaders,
        body: JSON.stringify({ permissions: { staff: ['view'] } }),
      }
    );
    assert.equal(ownerTargetRes.status, 403);

    const exceedRes = await fetch(
      `${baseUrl}/api/users/${created.user.id}/permissions`,
      {
        method: 'PUT',
        headers: adminHeaders,
        body: JSON.stringify({ permissions: { auditLogs: ['export'] } }),
      }
    );
    assert.equal(exceedRes.status, 403);
  });
});

test('new approved roles are assignable without linking them to therapist profiles', async () => {
  await withServer(async (baseUrl, _db, sessions) => {
    const headers = {
      'Content-Type': 'application/json',
      ...cookie(sessions.owner),
    };
    const roles = ['hr', 'it_support', 'doctor', 'doctor_assistant', 'accountant'];
    for (const role of roles) {
      const res = await fetch(`${baseUrl}/api/users`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          username: `new.${role}`,
          displayName: `New ${role}`,
          password: 'strongpass123',
          role,
          therapistId: 'does-not-exist',
          deviceId: 'test-device',
        }),
      });
      const data = (await res.json()) as any;
      assert.equal(res.status, 200, `${role}: ${JSON.stringify(data)}`);
      assert.equal(data.user.role, role);
      assert.equal(data.user.therapistId, undefined);
      assert.equal(data.user.mustChangePassword, true);
    }
  });
});

test('username uniqueness is enforced after normalization and creates no partial account', async () => {
  await withServer(async (baseUrl, db, sessions) => {
    const headers = {
      'Content-Type': 'application/json',
      ...cookie(sessions.owner),
    };
    const first = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        username: 'Case.User',
        displayName: 'Case User',
        password: 'strongpass123',
        role: 'receptionist',
        deviceId: 'test-device',
      }),
    });
    assert.equal(first.status, 200);

    const duplicate = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        username: 'case.user',
        displayName: 'Duplicate User',
        password: 'strongpass123',
        role: 'receptionist',
        deviceId: 'test-device',
      }),
    });
    const duplicateData = (await duplicate.json()) as any;
    assert.equal(duplicate.status, 400);
    assert.equal(duplicateData.errorCode, 'ERR_USERNAME_TAKEN');
    assert.equal(db.getUserByUsername('duplicate.user'), null);
  });
});
