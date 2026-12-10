import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkMultiDeviceAppointmentConflict,
  createEntityId,
  createPendingOperation,
  deriveConnectivityStatus,
  isDuplicateFinancialOperation,
} from './syncEngine';
import {
  decryptSensitiveJson,
  encryptSensitiveJson,
} from '../security/localCrypto';
import { INITIAL_APPOINTMENTS, INITIAL_TRANSACTIONS } from '../data/clinicSeed';
import { Appointment } from '../types/clinic';

test('createEntityId generates valid UUID v4 identifiers', () => {
  const id1 = createEntityId('pat');
  const id2 = createEntityId('pat');
  assert.notEqual(id1, id2);
  assert.match(
    id1,
    /^pat-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
  );
});

test('isDuplicateFinancialOperation blocks duplicate payments on retry or same idempotencyKey', () => {
  const op = createPendingOperation({
    entityType: 'payment',
    entityId: 'tx-999',
    operationType: 'create',
    idempotencyKey: 'pay:inv-2:tx-999',
    deviceId: 'dev-a',
    payload: {
      transaction: {
        ...INITIAL_TRANSACTIONS[0],
        id: 'tx-999',
        receiptNumber: 'RCP-9999',
      },
    },
  });

  const seenOps = new Set<string>();
  const seenKeys = new Set<string>();

  assert.equal(
    isDuplicateFinancialOperation(INITIAL_TRANSACTIONS, seenOps, seenKeys, op),
    false
  );

  seenOps.add(op.operationId);
  seenKeys.add(op.idempotencyKey);

  // Retrying the exact same operation must be deduplicated
  assert.equal(
    isDuplicateFinancialOperation(INITIAL_TRANSACTIONS, seenOps, seenKeys, op),
    true
  );

  // A second operation carrying the same transaction id must also be blocked
  const duplicateTxOp = createPendingOperation({
    entityType: 'payment',
    entityId: INITIAL_TRANSACTIONS[0].id,
    operationType: 'create',
    deviceId: 'dev-b',
    payload: { transaction: INITIAL_TRANSACTIONS[0] },
  });
  assert.equal(
    isDuplicateFinancialOperation(
      INITIAL_TRANSACTIONS,
      new Set(),
      new Set(),
      duplicateTxOp
    ),
    true
  );
});

test('checkMultiDeviceAppointmentConflict detects overlapping booking from another device', () => {
  const remoteAppt: Appointment = {
    ...INITIAL_APPOINTMENTS[0],
    id: createEntityId('appt'),
    date: '2026-11-18',
    startHour: 11,
    durationMinutes: 45,
    room: 'Room 1',
    therapistId: 'ther-1',
    status: 'scheduled',
  };

  const localOfflineAppt: Appointment = {
    ...remoteAppt,
    id: createEntityId('appt'),
    patientId: 'pat-3',
    therapistId: 'ther-4', // different therapist, SAME room 1 at 11:00
  };

  const conflict = checkMultiDeviceAppointmentConflict(
    [remoteAppt],
    localOfflineAppt,
    'device-local-a',
    { [remoteAppt.id]: 'device-remote-b' }
  );

  assert.ok(conflict);
  assert.match(conflict.reason, /Room 1 is occupied/);
  assert.match(conflict.reason, /another device/);
  assert.equal(conflict.conflictingAppointment?.id, remoteAppt.id);
});

test('deriveConnectivityStatus prioritizes sync errors/conflicts, then offline, then pending, then online', () => {
  const pendingOp = createPendingOperation({
    entityType: 'patient',
    entityId: 'pat-x',
    operationType: 'create',
    payload: {},
    deviceId: 'dev-1',
  });

  assert.equal(deriveConnectivityStatus(true, []), 'online');
  assert.equal(deriveConnectivityStatus(false, []), 'offline');
  assert.equal(deriveConnectivityStatus(true, [pendingOp]), 'pending-sync');
  assert.equal(
    deriveConnectivityStatus(true, [{ ...pendingOp, status: 'conflict' }]),
    'sync-error'
  );
  assert.equal(
    deriveConnectivityStatus(false, [{ ...pendingOp, status: 'error' }]),
    'sync-error'
  );
  assert.equal(
    deriveConnectivityStatus(true, [{ ...pendingOp, status: 'blocked' }]),
    'sync-error',
    'quarantined operations must not appear as pending synchronization'
  );
  assert.equal(
    deriveConnectivityStatus(false, [{ ...pendingOp, status: 'blocked' }]),
    'sync-error',
    'blocked operations remain actionable even while offline'
  );
});

test('Web Crypto AES-GCM encrypt/decrypt round-trips sensitive PHI payload cleanly', async () => {
  const key = await globalThis.crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  const samplePhi = {
    name: 'Elena Vance',
    diagnosis: 'Right Rotator Cuff Tendinopathy',
    amount: 480,
  };

  const envelope = await encryptSensitiveJson(samplePhi, key);
  assert.equal(envelope.v, 1);
  assert.ok(!envelope.ciphertext.includes('Elena'));

  const decrypted = await decryptSensitiveJson<typeof samplePhi>(envelope, key);
  assert.deepEqual(decrypted, samplePhi);
});
