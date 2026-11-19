import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getAccountDatabaseName,
  getAccountKeyId,
  getActiveAccountId,
  requireActiveAccountId,
  setActiveAccountId,
} from './accountContext';
import { ENCRYPTED_STORES, getSnapshotReplacementEntries, STORES } from './indexedDb';
import { createPendingOperation } from '../utils/syncEngine';
import { quarantineOperationsForAccount } from '../services/syncService';

test('account database and key namespaces isolate accounts and lock when logged out', () => {
  assert.notEqual(getAccountDatabaseName('user-a'), getAccountDatabaseName('user-b'));
  assert.notEqual(getAccountKeyId('user-a'), getAccountKeyId('user-b'));

  setActiveAccountId('user-a');
  assert.equal(getActiveAccountId(), 'user-a');
  assert.equal(requireActiveAccountId(), 'user-a');
  setActiveAccountId('user-b');
  assert.equal(requireActiveAccountId(), 'user-b');
  setActiveAccountId(null);
  assert.equal(getActiveAccountId(), null);
  assert.throws(() => requireActiveAccountId(), /authenticated account scope/);
});

test('all sensitive clinical stores use encryption', () => {
  for (const store of [
    STORES.PATIENTS,
    STORES.APPOINTMENTS,
    STORES.TREATMENT_PLANS,
    STORES.TREATMENT_PLAN_VERSIONS,
    STORES.TREATMENT_SESSIONS,
    STORES.MEDICAL_ATTACHMENTS,
    STORES.BODY_ANNOTATIONS,
    STORES.PENDING_SYNC_OPERATIONS,
  ]) {
    assert.equal(ENCRYPTED_STORES.has(store), true, `${store} must be encrypted`);
  }
});

test('snapshot replacements include empty collections and never replace the pending outbox', () => {
  const entries = getSnapshotReplacementEntries({ patients: [], sessions: [] });
  const stores = new Set(entries.map(([store]) => store));
  const patientRows = entries.find(([store]) => store === STORES.PATIENTS)?.[1];
  const sessionRows = entries.find(([store]) => store === STORES.TREATMENT_SESSIONS)?.[1];
  assert.deepEqual(patientRows, []);
  assert.deepEqual(sessionRows, []);
  assert.equal(stores.has(STORES.PENDING_SYNC_OPERATIONS), false);
});

test('legacy and cross-account operations are blocked, matching-account operations remain eligible', () => {
  setActiveAccountId('user-a');
  const matching = createPendingOperation({
    entityType: 'patient',
    entityId: 'patient-a',
    operationType: 'update',
    payload: {},
    deviceId: 'device-a',
  });
  const crossAccount = { ...matching, operationId: 'op-user-b', actorUserId: 'user-b' };
  const legacy = { ...matching, operationId: 'op-legacy', actorUserId: undefined };
  const result = quarantineOperationsForAccount(
    [matching, crossAccount, legacy],
    'user-a'
  );
  assert.equal(result.operations[0].status, 'pending');
  assert.equal(result.operations[1].status, 'blocked');
  assert.equal(result.operations[2].status, 'blocked');
  assert.deepEqual(result.newlyBlocked, ['op-user-b', 'op-legacy']);
  setActiveAccountId(null);
});