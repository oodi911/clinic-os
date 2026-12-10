import test from 'node:test';
import assert from 'node:assert/strict';
import type { AuthUser, PendingSyncOperation } from '../src/types/clinic.ts';
import { ClinicDatabase } from './database.ts';

test('sync push rejects legacy operations without an authenticated account owner', (t) => {
  const db = new ClinicDatabase(':memory:', false);
  t.after(() => db.db.close());

  const actor: AuthUser = {
    id: 'user-current',
    username: 'current-user',
    displayName: 'Current User',
    role: 'owner',
    title: 'Owner',
    initials: 'CU',
  };

  const operation = {
    operationId: 'op-without-owner',
    idempotencyKey: 'idem-without-owner',
    entityType: 'patient',
    entityId: 'patient-unowned',
    operationType: 'create',
    payload: {},
    createdAt: new Date().toISOString(),
    status: 'pending',
    retryCount: 0,
    deviceId: 'device-test',
  } as PendingSyncOperation;

  const [result] = db.pushSyncOperations({
    actor,
    deviceId: 'device-test',
    operations: [operation],
  });

  assert.deepEqual(result, {
    operationId: 'op-without-owner',
    status: 'rejected',
    error: 'ERR_SYNC_ORIGIN_MISMATCH',
  });
  assert.equal(
    (db.db.prepare('SELECT COUNT(*) AS count FROM patients').get() as { count: number }).count,
    0
  );
});
