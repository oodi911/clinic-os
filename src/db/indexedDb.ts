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
  TechnicalIssue,
  Therapist,
  TreatmentPlan,
  TreatmentPlanVersion,
  TreatmentRoomRecord,
  TreatmentSession,
  WeightMeasurement,
} from '../types/clinic';
import {
  DEFAULT_PAYMENT_METHODS,
} from '../data/clinicSeed';
import {
  ClinicCryptoError,
  deleteLocalMasterKey,
  decryptSensitiveJson,
  EncryptedEnvelope,
  encryptSensitiveJson,
  getOrCreateLocalMasterKey,
} from '../security/localCrypto';
import { createEntityId } from '../utils/syncEngine';
import {
  getAccountDatabaseName,
  getAccountKeyId,
  requireActiveAccountId,
} from './accountContext';

export const LEGACY_DB_NAME = 'clinic_os_db_v1';
const DB_VERSION = 3;

export const STORES = {
  META: 'clinic_meta',
  PATIENTS: 'patients',
  APPOINTMENTS: 'appointments',
  THERAPISTS: 'therapists',
  TREATMENT_ROOMS: 'treatment_rooms',
  TREATMENT_PLANS: 'treatment_plans',
  TREATMENT_PLAN_VERSIONS: 'treatment_plan_versions',
  TREATMENT_SESSIONS: 'treatment_sessions',
  PATIENT_WEIGHT_MEASUREMENTS: 'patient_weight_measurements',
  MEDICAL_ATTACHMENTS: 'medical_attachments',
  INVOICES: 'invoices',
  PAYMENTS: 'payments',
  PAYMENT_METHODS: 'payment_methods',
  CASH_CUSTODY_ACCOUNTS: 'cash_custody_accounts',
  CASH_HANDOVERS: 'cash_handovers',
  COLLECTION_REQUESTS: 'collection_requests',
  AUDIT_LOGS: 'audit_logs',
  PENDING_SYNC_OPERATIONS: 'pending_sync_operations',
  BODY_ANNOTATIONS: 'body_annotations',
  TECHNICAL_ISSUES: 'technical_issues',
  CLINIC_SETTINGS: 'clinic_settings',
} as const;

export type StoreName = (typeof STORES)[keyof typeof STORES];

export const ENCRYPTED_STORES = new Set<StoreName>([
  STORES.PATIENTS,
  STORES.APPOINTMENTS,
  STORES.TREATMENT_PLANS,
  STORES.TREATMENT_PLAN_VERSIONS,
  STORES.TREATMENT_SESSIONS,
  STORES.PATIENT_WEIGHT_MEASUREMENTS,
  STORES.MEDICAL_ATTACHMENTS,
  STORES.BODY_ANNOTATIONS,
  STORES.INVOICES,
  STORES.PAYMENTS,
  STORES.CASH_CUSTODY_ACCOUNTS,
  STORES.CASH_HANDOVERS,
  STORES.COLLECTION_REQUESTS,
  STORES.PENDING_SYNC_OPERATIONS,
  STORES.AUDIT_LOGS,
  STORES.TECHNICAL_ISSUES,
]);

export type PersistenceErrorCode =
  | 'CRYPTO_UNAVAILABLE'
  | 'DECRYPTION_FAILED'
  | 'QUOTA_EXCEEDED'
  | 'IDB_READ_FAILED'
  | 'IDB_WRITE_FAILED';

export class ClinicPersistenceError extends Error {
  public readonly code: PersistenceErrorCode;

  constructor(code: PersistenceErrorCode, message: string) {
    super(message);
    this.name = 'ClinicPersistenceError';
    this.code = code;
  }
}

interface StoredEncryptedRow {
  id?: string;
  operationId?: string;
  envelope: EncryptedEnvelope;
}

export interface PersistedClinicSnapshot {
  deviceId: string;
  patients: Patient[];
  appointments: Appointment[];
  therapists: Therapist[];
  treatmentRooms: TreatmentRoomRecord[];
  plans: TreatmentPlan[];
  planVersions: TreatmentPlanVersion[];
  sessions: TreatmentSession[];
  weightMeasurements: WeightMeasurement[];
  attachments: MedicalAttachmentRecord[];
  bodyAnnotations: BodyAnnotationRecord[];
  invoices: Invoice[];
  transactions: PaymentTransaction[];
  paymentMethods: PaymentMethodConfig[];
  custodyAccounts: CashCustodyAccount[];
  handovers: CashHandover[];
  collectionRequests: CollectionRequest[];
  auditLogs: AuditLogEntry[];
  pendingOperations: PendingSyncOperation[];
  technicalIssues: TechnicalIssue[];
  settings: ClinicSettings;
}

export type ServerSnapshotData = Partial<Omit<PersistedClinicSnapshot, 'deviceId' | 'pendingOperations'>>;

export function getSnapshotReplacementEntries(
  serverData: ServerSnapshotData
): Array<[StoreName, unknown[]]> {
  return [
    [STORES.PATIENTS, serverData.patients ?? []],
    [STORES.THERAPISTS, serverData.therapists ?? []],
    [STORES.TREATMENT_ROOMS, serverData.treatmentRooms ?? []],
    [STORES.TREATMENT_PLANS, serverData.plans ?? []],
    [STORES.TREATMENT_PLAN_VERSIONS, serverData.planVersions ?? []],
    [STORES.TREATMENT_SESSIONS, serverData.sessions ?? []],
    [STORES.PATIENT_WEIGHT_MEASUREMENTS, serverData.weightMeasurements ?? []],
    [STORES.APPOINTMENTS, serverData.appointments ?? []],
    [STORES.MEDICAL_ATTACHMENTS, serverData.attachments ?? []],
    [STORES.BODY_ANNOTATIONS, serverData.bodyAnnotations ?? []],
    [STORES.INVOICES, serverData.invoices ?? []],
    [STORES.PAYMENTS, serverData.transactions ?? []],
    [STORES.PAYMENT_METHODS, serverData.paymentMethods ?? []],
    [STORES.CASH_CUSTODY_ACCOUNTS, serverData.custodyAccounts ?? []],
    [STORES.CASH_HANDOVERS, serverData.handovers ?? []],
    [STORES.COLLECTION_REQUESTS, serverData.collectionRequests ?? []],
    [STORES.AUDIT_LOGS, serverData.auditLogs ?? []],
    [STORES.TECHNICAL_ISSUES, serverData.technicalIssues ?? []],
    [STORES.CLINIC_SETTINGS, serverData.settings ? [serverData.settings] : []],
  ];
}

export const DEFAULT_CLINIC_SETTINGS: ClinicSettings = {
  id: 'clinic_default',
  selectedBodyModelId: 'standard-neutral',
  activeCurrency: 'EGP',
  enableLifestyleIntake: true,
  paymentPermissions: {
    adminPaymentCollectorUserIds: [],
  },
  discountPolicy: {
    maxFixedDiscountEgp: 500,
    maxPercentDiscount: 25,
    requireReason: true,
    allowCashierDiscount: true,
  },
  printerConfig: {
    model: 'Xprinter XP-D200N',
    paperWidthMm: 80,
    connectionMode: 'browser-print',
    endpointUrl: 'http://localhost:9100/escpos',
    autoOpenCashDrawer: true,
    autoCutPaper: true,
  },
  updatedAt: '2026-11-14T08:00:00.000Z',
  updatedBy: 'Dr. Clara Chen',
};

const DEFAULT_SETTINGS = DEFAULT_CLINIC_SETTINGS;

function wrapIdbError(err: unknown, fallbackCode: PersistenceErrorCode): ClinicPersistenceError {
  if (err instanceof ClinicPersistenceError) return err;
  if (err instanceof ClinicCryptoError) {
    if (err.code === 'DECRYPTION_FAILED') {
      return new ClinicPersistenceError('DECRYPTION_FAILED', err.message);
    }
    return new ClinicPersistenceError('CRYPTO_UNAVAILABLE', err.message);
  }
  const domErr = err as { name?: string; message?: string } | null;
  if (domErr?.name === 'QuotaExceededError') {
    return new ClinicPersistenceError(
      'QUOTA_EXCEEDED',
      'Local browser storage quota exceeded. Free disk space and retry.'
    );
  }
  return new ClinicPersistenceError(
    fallbackCode,
    domErr?.message || 'IndexedDB storage operation failed.'
  );
}

function openClinicDb(accountId = requireActiveAccountId()): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(
        new ClinicPersistenceError(
          'IDB_READ_FAILED',
          'IndexedDB is not available in this browser.'
        )
      );
      return;
    }
    const req = indexedDB.open(getAccountDatabaseName(accountId), DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.META)) {
        db.createObjectStore(STORES.META, { keyPath: 'key' });
      }
      const entityStores: Array<{ name: StoreName; keyPath: string }> = [
        { name: STORES.PATIENTS, keyPath: 'id' },
        { name: STORES.APPOINTMENTS, keyPath: 'id' },
        { name: STORES.THERAPISTS, keyPath: 'id' },
        { name: STORES.TREATMENT_ROOMS, keyPath: 'id' },
        { name: STORES.TREATMENT_PLANS, keyPath: 'id' },
        { name: STORES.TREATMENT_PLAN_VERSIONS, keyPath: 'id' },
        { name: STORES.TREATMENT_SESSIONS, keyPath: 'id' },
        { name: STORES.PATIENT_WEIGHT_MEASUREMENTS, keyPath: 'id' },
        { name: STORES.MEDICAL_ATTACHMENTS, keyPath: 'id' },
        { name: STORES.INVOICES, keyPath: 'id' },
        { name: STORES.PAYMENTS, keyPath: 'id' },
        { name: STORES.PAYMENT_METHODS, keyPath: 'id' },
        { name: STORES.CASH_CUSTODY_ACCOUNTS, keyPath: 'id' },
        { name: STORES.CASH_HANDOVERS, keyPath: 'id' },
        { name: STORES.COLLECTION_REQUESTS, keyPath: 'id' },
        { name: STORES.AUDIT_LOGS, keyPath: 'id' },
        { name: STORES.PENDING_SYNC_OPERATIONS, keyPath: 'operationId' },
        { name: STORES.BODY_ANNOTATIONS, keyPath: 'id' },
        { name: STORES.TECHNICAL_ISSUES, keyPath: 'id' },
        { name: STORES.CLINIC_SETTINGS, keyPath: 'id' },
      ];
      for (const spec of entityStores) {
        if (!db.objectStoreNames.contains(spec.name)) {
          db.createObjectStore(spec.name, { keyPath: spec.keyPath });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(wrapIdbError(req.error, 'IDB_READ_FAILED'));
  });
}

function txPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(wrapIdbError(req.error, 'IDB_READ_FAILED'));
  });
}

async function getRequiredCryptoKey(accountId = requireActiveAccountId()): Promise<CryptoKey> {
  try {
    return await getOrCreateLocalMasterKey(getAccountKeyId(accountId));
  } catch (err) {
    throw wrapIdbError(err, 'CRYPTO_UNAVAILABLE');
  }
}

async function encodeRow(
  store: StoreName,
  record: unknown,
  key: CryptoKey
): Promise<unknown> {
  if (!ENCRYPTED_STORES.has(store)) {
    return record;
  }
  const envelope = await encryptSensitiveJson(record, key);
  if (store === STORES.PENDING_SYNC_OPERATIONS) {
    const op = record as PendingSyncOperation;
    return {
      operationId: op.operationId,
      envelope,
    } satisfies StoredEncryptedRow;
  }
  const ent = record as { id: string };
  return {
    id: ent.id,
    envelope,
  } satisfies StoredEncryptedRow;
}

async function decodeRow<T>(
  store: StoreName,
  raw: unknown,
  key: CryptoKey
): Promise<T> {
  if (
    raw &&
    typeof raw === 'object' &&
    'envelope' in raw
  ) {
    const row = raw as StoredEncryptedRow;
    try {
      return await decryptSensitiveJson<T>(row.envelope, key);
    } catch (err) {
      throw wrapIdbError(err, 'DECRYPTION_FAILED');
    }
  }
  if (ENCRYPTED_STORES.has(store)) {
    // Allow reading pre-v2 legacy plaintext pending_sync_operations rows cleanly
    // while keeping strict enforcement for new writes.
    if (store === STORES.PENDING_SYNC_OPERATIONS && raw && typeof raw === 'object' && 'operationId' in raw) {
      return raw as T;
    }
    throw new ClinicPersistenceError(
      'DECRYPTION_FAILED',
      `Unencrypted or malformed record detected in protected store '${store}'.`
    );
  }
  return raw as T;
}

async function readStoreAll<T>(
  db: IDBDatabase,
  store: StoreName,
  key: CryptoKey
): Promise<T[]> {
  const tx = db.transaction(store, 'readonly');
  const rawList = await txPromise(tx.objectStore(store).getAll());
  return Promise.all(rawList.map((item) => decodeRow<T>(store, item, key)));
}

async function writeStoreBatch(
  db: IDBDatabase,
  store: StoreName,
  records: unknown[],
  key: CryptoKey
): Promise<void> {
  if (records.length === 0) return;
  const encoded = await Promise.all(
    records.map((r) => encodeRow(store, r, key))
  );
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    const os = tx.objectStore(store);
    for (const item of encoded) {
      os.put(item);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(wrapIdbError(tx.error, 'IDB_WRITE_FAILED'));
    tx.onabort = () => reject(wrapIdbError(tx.error, 'IDB_WRITE_FAILED'));
  });
}

export async function putEntityRecord<T extends { id: string }>(
  store: StoreName,
  record: T
): Promise<void> {
  const accountId = requireActiveAccountId();
  const [db, key] = await Promise.all([
    openClinicDb(accountId),
    getRequiredCryptoKey(accountId),
  ]);
  try {
    const encoded = await encodeRow(store, record, key);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).put(encoded);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(wrapIdbError(tx.error, 'IDB_WRITE_FAILED'));
      tx.onabort = () => reject(wrapIdbError(tx.error, 'IDB_WRITE_FAILED'));
    });
  } finally {
    db.close();
  }
}

export async function putPendingOperation(
  operation: PendingSyncOperation
): Promise<void> {
  const accountId = requireActiveAccountId();
  const [db, key] = await Promise.all([
    openClinicDb(accountId),
    getRequiredCryptoKey(accountId),
  ]);
  try {
    const encoded = await encodeRow(STORES.PENDING_SYNC_OPERATIONS, operation, key);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORES.PENDING_SYNC_OPERATIONS, 'readwrite');
      tx.objectStore(STORES.PENDING_SYNC_OPERATIONS).put(encoded);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(wrapIdbError(tx.error, 'IDB_WRITE_FAILED'));
      tx.onabort = () => reject(wrapIdbError(tx.error, 'IDB_WRITE_FAILED'));
    });
  } finally {
    db.close();
  }
}

export async function deleteEntityRecord(
  store: StoreName,
  keyValue: string
): Promise<void> {
  const accountId = requireActiveAccountId();
  const db = await openClinicDb(accountId);
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).delete(keyValue);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(wrapIdbError(tx.error, 'IDB_WRITE_FAILED'));
    });
  } finally {
    db.close();
  }
}

/**
 * Atomic multi-store IndexedDB financial commit.
 * Encrypts all records upfront, then writes all stores inside a single
 * readwrite IndexedDB transaction so partial writes roll back automatically.
 */
export async function atomicFinancialCommit(params: {
  payments?: PaymentTransaction[];
  invoices?: Invoice[];
  custodyAccounts?: CashCustodyAccount[];
  handovers?: CashHandover[];
  collectionRequests?: CollectionRequest[];
  attachments?: MedicalAttachmentRecord[];
  auditLogs?: AuditLogEntry[];
  pendingOperations?: PendingSyncOperation[];
}): Promise<void> {
  const accountId = requireActiveAccountId();
  const [db, key] = await Promise.all([
    openClinicDb(accountId),
    getRequiredCryptoKey(accountId),
  ]);
  try {
    const entries: Array<{ store: StoreName; rows: unknown[] }> = [];
    if (params.payments?.length) {
      entries.push({ store: STORES.PAYMENTS, rows: params.payments });
    }
    if (params.invoices?.length) {
      entries.push({ store: STORES.INVOICES, rows: params.invoices });
    }
    if (params.custodyAccounts?.length) {
      entries.push({
        store: STORES.CASH_CUSTODY_ACCOUNTS,
        rows: params.custodyAccounts,
      });
    }
    if (params.handovers?.length) {
      entries.push({ store: STORES.CASH_HANDOVERS, rows: params.handovers });
    }
    if (params.collectionRequests?.length) {
      entries.push({
        store: STORES.COLLECTION_REQUESTS,
        rows: params.collectionRequests,
      });
    }
    if (params.attachments?.length) {
      entries.push({
        store: STORES.MEDICAL_ATTACHMENTS,
        rows: params.attachments,
      });
    }
    if (params.auditLogs?.length) {
      entries.push({ store: STORES.AUDIT_LOGS, rows: params.auditLogs });
    }
    if (params.pendingOperations?.length) {
      entries.push({
        store: STORES.PENDING_SYNC_OPERATIONS,
        rows: params.pendingOperations,
      });
    }

    if (entries.length === 0) return;

    const prepared = await Promise.all(
      entries.map(async ({ store, rows }) => ({
        store,
        encodedRows: await Promise.all(rows.map((r) => encodeRow(store, r, key))),
      }))
    );

    const storeNames = prepared.map((p) => p.store);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeNames, 'readwrite');
      for (const { store, encodedRows } of prepared) {
        const os = tx.objectStore(store);
        for (const item of encodedRows) {
          os.put(item);
        }
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(wrapIdbError(tx.error, 'IDB_WRITE_FAILED'));
      tx.onabort = () => reject(wrapIdbError(tx.error, 'IDB_WRITE_FAILED'));
    });
  } finally {
    db.close();
  }
}

export async function putTechnicalIssue(issue: TechnicalIssue): Promise<void> {
  return putEntityRecord(STORES.TECHNICAL_ISSUES, issue);
}

export async function putBodyAnnotation(
  annotation: BodyAnnotationRecord
): Promise<void> {
  return putEntityRecord(STORES.BODY_ANNOTATIONS, annotation);
}

export async function putClinicSettings(
  settings: ClinicSettings
): Promise<void> {
  return putEntityRecord(STORES.CLINIC_SETTINGS, settings);
}

export async function mergeServerSnapshotToIdb(serverData: {
  patients?: Patient[];
  therapists?: Therapist[];
  treatmentRooms?: TreatmentRoomRecord[];
  plans?: TreatmentPlan[];
  planVersions?: TreatmentPlanVersion[];
  sessions?: TreatmentSession[];
  weightMeasurements?: WeightMeasurement[];
  appointments?: Appointment[];
  attachments?: MedicalAttachmentRecord[];
  bodyAnnotations?: BodyAnnotationRecord[];
  invoices?: Invoice[];
  transactions?: PaymentTransaction[];
  paymentMethods?: PaymentMethodConfig[];
  custodyAccounts?: CashCustodyAccount[];
  handovers?: CashHandover[];
  collectionRequests?: CollectionRequest[];
  auditLogs?: AuditLogEntry[];
  technicalIssues?: TechnicalIssue[];
  settings?: ClinicSettings;
}): Promise<void> {
  const accountId = requireActiveAccountId();
  const [db, key] = await Promise.all([
    openClinicDb(accountId),
    getRequiredCryptoKey(accountId),
  ]);
  try {
    const replacements = getSnapshotReplacementEntries(serverData);
    const prepared = await Promise.all(
      replacements.map(async ([store, records]) => ({
        store,
        encoded: await Promise.all(records.map((record) => encodeRow(store, record, key))),
      }))
    );
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(prepared.map(({ store }) => store), 'readwrite');
      for (const { store, encoded } of prepared) {
        const objectStore = tx.objectStore(store);
        objectStore.clear();
        for (const record of encoded) objectStore.put(record);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(wrapIdbError(tx.error, 'IDB_WRITE_FAILED'));
      tx.onabort = () => reject(wrapIdbError(tx.error, 'IDB_WRITE_FAILED'));
    });
  } finally {
    db.close();
  }
}

export async function inspectLegacyPendingOperationCount(): Promise<number> {
  if (typeof indexedDB === 'undefined') return 0;
  return new Promise<number>((resolve, reject) => {
    const request = indexedDB.open(LEGACY_DB_NAME);
    let newlyCreated = false;
    request.onupgradeneeded = () => {
      newlyCreated = true;
      request.transaction?.abort();
    };
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORES.PENDING_SYNC_OPERATIONS)) {
        db.close();
        resolve(0);
        return;
      }
      const tx = db.transaction(STORES.PENDING_SYNC_OPERATIONS, 'readonly');
      const countRequest = tx.objectStore(STORES.PENDING_SYNC_OPERATIONS).count();
      countRequest.onsuccess = () => resolve(countRequest.result);
      countRequest.onerror = () => reject(countRequest.error);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    };
    request.onerror = () => {
      if (newlyCreated) resolve(0);
      else reject(request.error);
    };
  });
}

export async function bootstrapClinicDatabase(): Promise<PersistedClinicSnapshot> {
  const accountId = requireActiveAccountId();
  const [db, key] = await Promise.all([
    openClinicDb(accountId),
    getRequiredCryptoKey(accountId),
  ]);
  try {
    const metaTx = db.transaction(STORES.META, 'readonly');
    const seededMeta = (await txPromise(
      metaTx.objectStore(STORES.META).get('seeded_v1')
    )) as { key: string; value: boolean } | undefined;
    const deviceMeta = (await txPromise(
      metaTx.objectStore(STORES.META).get('device_id')
    )) as { key: string; value: string } | undefined;

    let deviceId = deviceMeta?.value;
    if (!deviceId) {
      deviceId = createEntityId('dev');
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORES.META, 'readwrite');
        tx.objectStore(STORES.META).put({ key: 'device_id', value: deviceId });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(wrapIdbError(tx.error, 'IDB_WRITE_FAILED'));
      });
    }

    if (!seededMeta?.value) {
      await writeStoreBatch(db, STORES.PAYMENT_METHODS, DEFAULT_PAYMENT_METHODS, key);
      await writeStoreBatch(db, STORES.CLINIC_SETTINGS, [DEFAULT_SETTINGS], key);
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORES.META, 'readwrite');
        tx.objectStore(STORES.META).put({ key: 'seeded_v1', value: true });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(wrapIdbError(tx.error, 'IDB_WRITE_FAILED'));
      });
    }

    // Ensure v3 stores are populated for upgraded pre-existing v2 databases
    const existingMethods = await readStoreAll<PaymentMethodConfig>(
      db,
      STORES.PAYMENT_METHODS,
      key
    );
    if (existingMethods.length === 0) {
      await writeStoreBatch(db, STORES.PAYMENT_METHODS, DEFAULT_PAYMENT_METHODS, key);
    }

    const existingPlanVersions = await readStoreAll<TreatmentPlanVersion>(
      db,
      STORES.TREATMENT_PLAN_VERSIONS,
      key
    );
    if (existingPlanVersions.length === 0) {
      const currentPlans = await readStoreAll<TreatmentPlan>(db, STORES.TREATMENT_PLANS, key);
      if (currentPlans.length > 0) {
        await writeStoreBatch(
          db,
          STORES.TREATMENT_PLAN_VERSIONS,
          currentPlans.map((pl) => ({
            id: `pv-${pl.id}-v1`,
            planId: pl.id,
            patientId: pl.patientId,
            version: pl.currentVersion ?? 1,
            title: pl.title,
            diagnosis: pl.diagnosis,
            packageName: pl.packageName,
            totalSessions: pl.totalSessions,
            frequency: pl.frequency ?? '3x weekly',
            goals: pl.goals,
            plannedInterventions:
              pl.plannedInterventions ?? 'Manual therapy & progressive therapeutic exercise',
            status: pl.status,
            changeSummary: 'Initial treatment plan baseline',
            updatedBy: 'Dr. Clara Chen',
            updatedAt: `${pl.startDate}T09:00:00.000Z`,
          })),
          key
        );
      }
    }

    const [
      patients,
      appointments,
      therapists,
      treatmentRooms,
      plans,
      planVersions,
      sessions,
      weightMeasurements,
      attachments,
      bodyAnnotations,
      invoices,
      transactions,
      paymentMethods,
      custodyAccounts,
      handovers,
      collectionRequests,
      auditLogs,
      pendingOperations,
      technicalIssues,
      settingsList,
    ] = await Promise.all([
      readStoreAll<Patient>(db, STORES.PATIENTS, key),
      readStoreAll<Appointment>(db, STORES.APPOINTMENTS, key),
      readStoreAll<Therapist>(db, STORES.THERAPISTS, key),
      readStoreAll<TreatmentRoomRecord>(db, STORES.TREATMENT_ROOMS, key),
      readStoreAll<TreatmentPlan>(db, STORES.TREATMENT_PLANS, key),
      readStoreAll<TreatmentPlanVersion>(db, STORES.TREATMENT_PLAN_VERSIONS, key),
      readStoreAll<TreatmentSession>(db, STORES.TREATMENT_SESSIONS, key),
      readStoreAll<WeightMeasurement>(db, STORES.PATIENT_WEIGHT_MEASUREMENTS, key),
      readStoreAll<MedicalAttachmentRecord>(db, STORES.MEDICAL_ATTACHMENTS, key),
      readStoreAll<BodyAnnotationRecord>(db, STORES.BODY_ANNOTATIONS, key),
      readStoreAll<Invoice>(db, STORES.INVOICES, key),
      readStoreAll<PaymentTransaction>(db, STORES.PAYMENTS, key),
      readStoreAll<PaymentMethodConfig>(db, STORES.PAYMENT_METHODS, key),
      readStoreAll<CashCustodyAccount>(db, STORES.CASH_CUSTODY_ACCOUNTS, key),
      readStoreAll<CashHandover>(db, STORES.CASH_HANDOVERS, key),
      readStoreAll<CollectionRequest>(db, STORES.COLLECTION_REQUESTS, key),
      readStoreAll<AuditLogEntry>(db, STORES.AUDIT_LOGS, key),
      readStoreAll<PendingSyncOperation>(
        db,
        STORES.PENDING_SYNC_OPERATIONS,
        key
      ),
      readStoreAll<TechnicalIssue>(db, STORES.TECHNICAL_ISSUES, key),
      readStoreAll<ClinicSettings>(db, STORES.CLINIC_SETTINGS, key),
    ]);

    const rawSettings = settingsList[0];
    const mergedSettings: ClinicSettings = rawSettings
      ? {
          ...DEFAULT_SETTINGS,
          ...rawSettings,
          discountPolicy: {
            ...DEFAULT_SETTINGS.discountPolicy!,
            ...(rawSettings.discountPolicy ?? {}),
          },
          printerConfig: {
            ...DEFAULT_SETTINGS.printerConfig!,
            ...(rawSettings.printerConfig ?? {}),
          },
        }
      : DEFAULT_SETTINGS;

    return {
      deviceId,
      patients,
      appointments,
      therapists,
      treatmentRooms,
      plans,
      planVersions: planVersions.sort((a, b) => b.version - a.version),
      sessions,
      weightMeasurements: weightMeasurements.sort((a, b) =>
        b.recordedDate.localeCompare(a.recordedDate) || b.recordedAt.localeCompare(a.recordedAt)
      ),
      attachments,
      bodyAnnotations: bodyAnnotations.sort((a, b) =>
        b.timestamp.localeCompare(a.timestamp)
      ),
      invoices,
      transactions,
      paymentMethods: paymentMethods.sort((a, b) => a.sortOrder - b.sortOrder),
      custodyAccounts,
      handovers,
      collectionRequests,
      auditLogs: auditLogs.sort((a, b) =>
        b.timestamp.localeCompare(a.timestamp)
      ),
      pendingOperations: pendingOperations.sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt)
      ),
      technicalIssues: technicalIssues.sort((a, b) =>
        b.timestamp.localeCompare(a.timestamp)
      ),
      settings: mergedSettings,
    };
  } finally {
    db.close();
  }
}

export async function getIndexedDbHealth(): Promise<{
  ok: boolean;
  storeCount: number;
}> {
  try {
    const accountId = requireActiveAccountId();
    const db = await openClinicDb(accountId);
    const count = db.objectStoreNames.length;
    db.close();
    return { ok: count >= 14, storeCount: count };
  } catch {
    return { ok: false, storeCount: 0 };
  }
}

export async function clearAllLocalClinicData(): Promise<void> {
  const accountId = requireActiveAccountId();
  const accountDbName = getAccountDatabaseName(accountId);
  const accountKeyId = getAccountKeyId(accountId);
  await Promise.all([
    new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase(accountDbName);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      req.onblocked = () => resolve();
    }),
    deleteLocalMasterKey(accountKeyId),
  ]);
}
