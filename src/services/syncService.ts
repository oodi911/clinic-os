import { putPendingOperation } from '../db/indexedDb';
import {
  Appointment,
  AuditLogEntry,
  BodyAnnotationRecord,
  CashCustodyAccount,
  CashHandover,
  ClinicSettings,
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
} from '../types/clinic';

interface PushResponseItem {
  operationId: string;
  status: 'synced' | 'duplicate-ignored' | 'conflict' | 'rejected';
  conflict?: SyncConflictDetails;
  error?: string;
}

export interface SyncBatchResult {
  operations: PendingSyncOperation[];
  pushedCount: number;
  conflictCount: number;
  errorMessage: string | null;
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
  invoices: Invoice[];
  transactions: PaymentTransaction[];
  paymentMethods: PaymentMethodConfig[];
  custodyAccounts: CashCustodyAccount[];
  handovers: CashHandover[];
  auditLogs: AuditLogEntry[];
  technicalIssues: TechnicalIssue[];
  settings: ClinicSettings;
}

export async function pullServerState(): Promise<ServerStateSnapshot | null> {
  const response = await fetch('/api/sync/state', {
    credentials: 'include',
  });
  if (!response.ok) {
    return null;
  }
  const data = (await response.json()) as ServerStateSnapshot & { ok?: boolean };
  return data.ok ? data : null;
}

export async function syncPendingOperations(
  deviceId: string,
  allOperations: PendingSyncOperation[]
): Promise<SyncBatchResult> {
  const opsToPush = allOperations
    .filter((op) => op.status === 'pending' || op.status === 'error')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  if (opsToPush.length === 0) {
    return {
      operations: allOperations,
      pushedCount: 0,
      conflictCount: allOperations.filter((op) => op.status === 'conflict').length,
      errorMessage: null,
    };
  }

  try {
    const response = await fetch('/api/sync/push', {
      method: 'POST',
      credentials: 'include',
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
      } else if (res.status === 'rejected') {
        const nextOp: PendingSyncOperation = {
          ...op,
          status: 'error',
          retryCount: op.retryCount + 1,
          errorDetails: res.error ?? 'Operation rejected by server RBAC or validation.',
        };
        await putPendingOperation(nextOp);
        updatedMap.set(op.operationId, nextOp);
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
      }
    }

    const merged = allOperations.map(
      (op) => updatedMap.get(op.operationId) ?? op
    );

    return {
      operations: merged,
      pushedCount,
      conflictCount: merged.filter((op) => op.status === 'conflict').length,
      errorMessage: null,
    };
  } catch (err) {
    const errMsg =
      err instanceof Error
        ? err.message
        : 'Unable to reach clinic sync server.';
    const updatedMap = new Map<string, PendingSyncOperation>();

    for (const op of opsToPush) {
      const nextOp: PendingSyncOperation = {
        ...op,
        status: 'error',
        retryCount: op.retryCount + 1,
        errorDetails: errMsg,
      };
      await putPendingOperation(nextOp);
      updatedMap.set(op.operationId, nextOp);
    }

    return {
      operations: allOperations.map(
        (op) => updatedMap.get(op.operationId) ?? op
      ),
      pushedCount: 0,
      conflictCount: allOperations.filter((op) => op.status === 'conflict').length,
      errorMessage: errMsg,
    };
  }
}
