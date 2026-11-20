import test from 'node:test';
import assert from 'node:assert/strict';
import { createEntityId } from './syncEngine';
import { buildAppointmentMovePayload, summarizeMoveFeedback } from './appointmentCalendar';
import { quarantineOperationsForAccount } from '../services/syncService';
import { INITIAL_APPOINTMENTS, TODAY_DATE } from '../data/clinicSeed';
import type { PendingSyncOperation } from '../types/clinic';

const appt = INITIAL_APPOINTMENTS[0];

function moveOperation(actorUserId: string): PendingSyncOperation {
  const operationId = createEntityId('op');
  const payload = buildAppointmentMovePayload(appt, {
    date: TODAY_DATE,
    startHour: 12,
    durationMinutes: 45,
    therapistId: appt.therapistId,
    room: 'Room 1',
    visitType: 'In-Clinic',
  });
  return {
    operationId,
    actorUserId,
    idempotencyKey: `appointment:${appt.id}:${operationId}`,
    entityType: payload.entityType,
    entityId: payload.entityId,
    operationType: payload.operationType,
    payload: payload.payload,
    createdAt: new Date().toISOString(),
    status: 'pending',
    retryCount: 0,
    deviceId: 'device-a',
  };
}

test('offline appointment move keeps the authorized outbox payload without override', () => {
  const op = moveOperation('account-a');

  assert.equal(op.entityType, 'appointment');
  assert.equal(op.entityId, appt.id);
  assert.equal(op.operationType, 'update');
  assert.equal(op.status, 'pending');
  assert.equal(
    Object.prototype.hasOwnProperty.call(op.payload as object, 'forceOverride'),
    false
  );
  assert.equal(
    (op.payload as { appointment: { startHour: number } }).appointment.startHour,
    12
  );
});

test('cross-account appointment move operations are quarantined, owner stays eligible', () => {
  const own = moveOperation('account-a');
  const foreign = moveOperation('account-b');

  const result = quarantineOperationsForAccount([own, foreign], 'account-a');

  assert.equal(result.operations[0].status, 'pending');
  assert.equal(result.operations[1].status, 'blocked');
  assert.deepEqual(result.newlyBlocked, [foreign.operationId]);
});

test('queued offline move is a non-failure outcome while conflict is a failure', () => {
  const queued = summarizeMoveFeedback([{ status: 'queued' }], 'en');
  const conflict = summarizeMoveFeedback([{ status: 'conflict' }], 'en');

  assert.equal(queued.ok, true);
  assert.equal(queued.status, 'queued');
  assert.equal(conflict.ok, false);
  assert.equal(conflict.status, 'conflict');
});
