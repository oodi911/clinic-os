import { putPendingOperation } from '../db/indexedDb';
import { apiFetch } from './apiClient';
import {
  Appointment,
  AuditLogEntry,
  BodyAnnotationRecord,
  CashCustodyAccount,
  CashHandover,
  ClinicSettings,
  CollectionRequest,
  Invoice,
  MedicalAttachmentRecord,
  Patient,
  PaymentMethodConfig,
  PaymentTransaction,
  PendingSyncOperation,
  SyncConflictDetails,
  TechnicalIssue,
  Therapist,
  TreatmentPlan,
  TreatmentPlanVersion,
  TreatmentRoomRecord,
  TreatmentSession,
  WeightMeasurement,
} from '../types/clinic';

interface PushResponseItem {
  operationId: string;
  status: 'synced' | 'duplicate-ignored' | 'conflict' | 'rejected';
  conflict?: SyncConflictDetails;
  error?: string;
}

export interface SyncOperationOutcome {
  operationId: string;
  status: 'synced' | 'duplicate-ignored' | 'conflict' | 'rejected' | 'error';
  error?: string;
}

export interface SyncBatchResult {
  operations: PendingSyncOperation[];
  pushedCount: number;
  conflictCount: number;
  errorMessage: string | null;
  /** Additive per-operation view used for explicit UI feedback only. */
  operationOutcomes: SyncOperationOutcome[];
}

export interface ServerStateSnapshot {
  patients: Patient[];
  therapists: Therapist[];
  treatmentRooms: TreatmentRoomRecord[];
  plans: TreatmentPlan[];
  planVersions: TreatmentPlanVersion[];
  sessions: TreatmentSession[];
  appointments: Appointment[];
  attachments: MedicalAttachmentRecord[];
  bodyAnnotations: BodyAnnotationRecord[];
  weightMeasurements?: WeightMeasurement[];
  invoices: Invoice[];
  transactions: PaymentTransaction[];
  paymentMethods: PaymentMethodConfig[];
  custodyAccounts: CashCustodyAccount[];
  handovers: CashHandover[];
  collectionRequests: CollectionRequest[];
  auditLogs: AuditLogEntry[];
  technicalIssues: TechnicalIssue[];
  settings: ClinicSettings;
}

export function quarantineOperationsForAccount(
  operations: PendingSyncOperation[],
  actorUserId: string
): { operations: PendingSyncOperation[]; newlyBlocked: string[] } {
  const newlyBlocked: string[] = [];
  const scoped = operations.map((operation) => {
    if (
      operation.status !== 'blocked' &&
      operation.status !== 'synced' &&
      operation.status !== 'conflict' &&
      operation.actorUserId !== actorUserId
    ) {
      newlyBlocked.push(operation.operationId);
      return {
        ...operation,
        status: 'blocked' as const,
        errorDetails: operation.actorUserId
          ? 'Quarantined: this operation belongs to a different authenticated account.'
          : 'Quarantined: this legacy operation has no authenticated account owner.',
      };
    }
    return operation;
  });
  return { operations: scoped, newlyBlocked };
}

export class ServerSyncError extends Error {
  public readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ServerSyncError';
    this.status = status;
  }
}

export async function pullServerState(): Promise<ServerStateSnapshot | null> {
  const response = await apiFetch('/api/sync/state');
  if (!response.ok) {
    throw new ServerSyncError(
      response.status,
      `Failed to load authoritative clinic state (HTTP ${response.status}).`
    );
  }
  const data = (await response.json()) as ServerStateSnapshot & { ok?: boolean };
  return data.ok ? data : null;
}

export async function syncPendingOperations(
  deviceId: string,
  actorUserId: string,
  allOperations: PendingSyncOperation[]
): Promise<SyncBatchResult> {
  const { operations: originChecked, newlyBlocked } =
    quarantineOperationsForAccount(allOperations, actorUserId);
  for (const operation of originChecked) {
    if (newlyBlocked.includes(operation.operationId)) {
      await putPendingOperation(operation);
    }
  }
  const opsToPush = originChecked
    .filter((op) => op.actorUserId === actorUserId && (op.status === 'pending' || op.status === 'error'))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  if (opsToPush.length === 0) {
    return {
      operations: originChecked,
      pushedCount: 0,
      conflictCount: originChecked.filter((op) => op.status === 'conflict').length,
      errorMessage: null,
      operationOutcomes: [],
    };
  }

  try {
    const response = await apiFetch('/api/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-device-id': deviceId,
      },
      body: JSON.stringify({ deviceId, operations: opsToPush }),
    });

    if (!response.ok) {
      throw new Error(`Sync endpoint returned HTTP ${response.status}`);
    }

    const data = (await response.json()) as {
      syncedAt?: string;
      results?: PushResponseItem[];
    };
    const resultsById = new Map<string, PushResponseItem>(
      (data.results ?? []).map((r) => [r.operationId, r])
    );

    const updatedMap = new Map<string, PendingSyncOperation>();
    const operationOutcomes: SyncOperationOutcome[] = [];
    let pushedCount = 0;
    let conflictCount = 0;

    for (const op of opsToPush) {
      const res = resultsById.get(op.operationId);
      if (!res) continue;

      if (res.status === 'conflict') {
        conflictCount += 1;
        const nextOp: PendingSyncOperation = {
          ...op,
          status: 'conflict',
          retryCount: op.retryCount + 1,
          conflict: res.conflict,
          errorDetails:
            res.conflict?.reason ??
            'Multi-device appointment scheduling conflict detected.',
        };
        await putPendingOperation(nextOp);
        updatedMap.set(op.operationId, nextOp);
        operationOutcomes.push({
          operationId: op.operationId,
          status: 'conflict',
          error: nextOp.errorDetails,
        });
      } else if (res.status === 'rejected') {
        const blocked =
          res.error?.startsWith('ERR_FORBIDDEN') === true ||
          res.error?.startsWith('ERR_SYNC_ORIGIN_') === true ||
          res.error?.startsWith('ERR_INVALID_') === true;
        const nextOp: PendingSyncOperation = {
          ...op,
          status: blocked ? 'blocked' : 'error',
          retryCount: op.retryCount + 1,
          errorDetails: blocked
            ? `Quarantined by server authorization: ${res.error}`
            : res.error ?? 'Operation rejected by server.',
        };
        await putPendingOperation(nextOp);
        updatedMap.set(op.operationId, nextOp);
        operationOutcomes.push({
          operationId: op.operationId,
          status: nextOp.status === 'blocked' ? 'rejected' : 'error',
          error: nextOp.errorDetails,
        });
      } else {
        pushedCount += 1;
        const nextOp: PendingSyncOperation = {
          ...op,
          status: 'synced',
          errorDetails: undefined,
          conflict: undefined,
        };
        await putPendingOperation(nextOp);
        updatedMap.set(op.operationId, nextOp);
        operationOutcomes.push({
          operationId: op.operationId,
          status: res.status === 'duplicate-ignored' ? 'duplicate-ignored' : 'synced',
        });
      }
    }

    const merged = originChecked.map(
      (op) => updatedMap.get(op.operationId) ?? op
    );

    return {
      operations: merged,
      pushedCount,
      conflictCount: merged.filter((op) => op.status === 'conflict').length,
      errorMessage: null,
      operationOutcomes,
    };
  } catch (err) {
    const errMsg =
      err instanceof Error
        ? err.message
        : 'Unable to reach clinic sync server.';
    const updatedMap = new Map<string, PendingSyncOperation>();
    const operationOutcomes: SyncOperationOutcome[] = [];

    for (const op of opsToPush) {
      const nextOp: PendingSyncOperation = {
        ...op,
        status: 'error',
        retryCount: op.retryCount + 1,
        errorDetails: errMsg,
      };
      await putPendingOperation(nextOp);
      updatedMap.set(op.operationId, nextOp);
      operationOutcomes.push({
        operationId: op.operationId,
        status: 'error',
        error: errMsg,
      });
    }

    return {
      operations: originChecked.map(
        (op) => updatedMap.get(op.operationId) ?? op
      ),
      pushedCount: 0,
      conflictCount: originChecked.filter((op) => op.status === 'conflict').length,
      errorMessage: errMsg,
      operationOutcomes,
    };
  }
}
