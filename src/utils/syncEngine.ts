import {
  Appointment,
  AuditEntityType,
  AuditLogEntry,
  ConnectivityStatus,
  PaymentTransaction,
  PendingSyncOperation,
  SyncConflictDetails,
  SyncEntityType,
  SyncOperationType,
  UserRole,
} from '../types/clinic';
import { detectAppointmentConflict } from './clinicLogic';
import { getActiveAccountId } from '../db/accountContext';

export function createEntityId(prefix?: string): string {
  const uuid = globalThis.crypto.randomUUID();
  return prefix ? `${prefix}-${uuid}` : uuid;
}

export function createAuditLogEntry(params: {
  actor: string;
  actorRole?: UserRole | 'system';
  deviceId: string;
  entityType: AuditEntityType;
  entityId: string;
  action: AuditLogEntry['action'];
  summary: string;
  beforeValue?: string;
  afterValue?: string;
  result?: 'Success' | 'Failure';
  errorCode?: string;
  timestamp?: string;
}): AuditLogEntry {
  return {
    id: createEntityId('aud'),
    timestamp: params.timestamp ?? new Date().toISOString(),
    actor: params.actor,
    actorRole: params.actorRole,
    deviceId: params.deviceId,
    entityType: params.entityType,
    entityId: params.entityId,
    action: params.action,
    summary: params.summary,
    beforeValue: params.beforeValue,
    afterValue: params.afterValue,
    result: params.result ?? 'Success',
    errorCode: params.errorCode,
  };
}

export function createPendingOperation(params: {
  entityType: SyncEntityType;
  entityId: string;
  operationType: SyncOperationType;
  payload: unknown;
  deviceId: string;
  idempotencyKey?: string;
  createdAt?: string;
}): PendingSyncOperation {
  const operationId = createEntityId('op');
  return {
    operationId,
    actorUserId: getActiveAccountId() ?? undefined,
    idempotencyKey:
      params.idempotencyKey ?? `${params.entityType}:${params.entityId}:${operationId}`,
    entityType: params.entityType,
    entityId: params.entityId,
    operationType: params.operationType,
    payload: params.payload,
    createdAt: params.createdAt ?? new Date().toISOString(),
    status: 'pending',
    retryCount: 0,
    deviceId: params.deviceId,
  };
}

export function isDuplicateFinancialOperation(
  existingTransactions: PaymentTransaction[],
  processedOperationIds: Set<string>,
  processedIdempotencyKeys: Set<string>,
  operation: PendingSyncOperation
): boolean {
  if (processedOperationIds.has(operation.operationId)) {
    return true;
  }
  if (processedIdempotencyKeys.has(operation.idempotencyKey)) {
    return true;
  }
  if (operation.entityType === 'payment') {
    const payload = operation.payload as
      | { transaction?: PaymentTransaction }
      | PaymentTransaction;
    const tx =
      payload &&
      typeof payload === 'object' &&
      'transaction' in payload &&
      payload.transaction
        ? payload.transaction
        : (payload as PaymentTransaction);
    if (tx?.id && existingTransactions.some((e) => e.id === tx.id)) {
      return true;
    }
    if (
      tx?.receiptNumber &&
      existingTransactions.some((e) => e.receiptNumber === tx.receiptNumber)
    ) {
      return true;
    }
  }
  return false;
}

export function checkMultiDeviceAppointmentConflict(
  serverAppointments: Appointment[],
  incomingAppointment: Appointment,
  incomingDeviceId: string,
  existingDeviceMap: Record<string, string>
): SyncConflictDetails | null {
  const conflict = detectAppointmentConflict(
    serverAppointments,
    {
      date: incomingAppointment.date,
      startHour: incomingAppointment.startHour,
      durationMinutes: incomingAppointment.durationMinutes,
      therapistId: incomingAppointment.therapistId,
      room: incomingAppointment.room,
      visitType: incomingAppointment.visitType,
    },
    incomingAppointment.id
  );

  if (!conflict.hasConflict) {
    return null;
  }

  const conflictingAppt =
    conflict.roomConflict ?? conflict.therapistConflict ?? undefined;
  const sourceDevice = conflictingAppt
    ? existingDeviceMap[conflictingAppt.id]
    : undefined;
  const crossDeviceNote =
    sourceDevice && sourceDevice !== incomingDeviceId
      ? ` (booked on another device ${sourceDevice.slice(0, 8)})`
      : '';

  return {
    reason: `${conflict.message ?? 'Appointment slot overlap'}${crossDeviceNote}`,
    conflictingAppointment: conflictingAppt,
    detectedAt: new Date().toISOString(),
  };
}

export function deriveConnectivityStatus(
  isOnline: boolean,
  operations: PendingSyncOperation[]
): ConnectivityStatus {
  const activeOps = operations.filter((op) => op.status !== 'synced');
  // Blocked operations are quarantined and will never be retried automatically.
  // Surface them as an actionable sync error rather than a perpetual pending state.
  const hasErrorOrConflict = activeOps.some(
    (op) =>
      op.status === 'error' ||
      op.status === 'conflict' ||
      op.status === 'blocked'
  );
  if (hasErrorOrConflict) {
    return 'sync-error';
  }
  if (!isOnline) {
    return 'offline';
  }
  if (activeOps.length > 0) {
    return 'pending-sync';
  }
  return 'online';
}
