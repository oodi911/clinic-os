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
  TechnicalIssue,
  Therapist,
  TreatmentPlan,
  TreatmentPlanVersion,
  TreatmentRoomRecord,
  TreatmentSession,
} from '../types/clinic';
import {
  CLINIC_LOCATIONS,
  DEFAULT_PAYMENT_METHODS,
  INITIAL_APPOINTMENTS,
  INITIAL_CUSTODY_ACCOUNTS,
  INITIAL_HANDOVERS,
  INITIAL_INVOICES,
  INITIAL_PATIENTS,
  INITIAL_PLANS,
  INITIAL_SESSIONS,
  INITIAL_THERAPISTS,
  INITIAL_TRANSACTIONS,
} from '../data/clinicSeed';
import {
  ClinicCryptoError,
  decryptSensitiveJson,
  EncryptedEnvelope,
  encryptSensitiveJson,
  getOrCreateLocalMasterKey,
  wipeKeystore,
} from '../security/localCrypto';
import { createEntityId } from '../utils/syncEngine';

const DB_NAME = 'clinic_os_db_v1';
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
  MEDICAL_ATTACHMENTS: 'medical_attachments',
  INVOICES: 'invoices',
  PAYMENTS: 'payments',
  PAYMENT_METHODS: 'payment_methods',
  CASH_CUSTODY_ACCOUNTS: 'cash_custody_accounts',
  CASH_HANDOVERS: 'cash_handovers',
  AUDIT_LOGS: 'audit_logs',
  PENDING_SYNC_OPERATIONS: 'pending_sync_operations',
  BODY_ANNOTATIONS: 'body_annotations',
  TECHNICAL_ISSUES: 'technical_issues',
  CLINIC_SETTINGS: 'clinic_settings',
} as const;

export type StoreName = (typeof STORES)[keyof typeof STORES];

export const ENCRYPTED_STORES = new Set<StoreName>([
  STORES.PATIENTS,
  STORES.TREATMENT_SESSIONS,
  STORES.MEDICAL_ATTACHMENTS,
  STORES.INVOICES,
  STORES.PAYMENTS,
  STORES.CASH_CUSTODY_ACCOUNTS,
  STORES.CASH_HANDOVERS,
  STORES.PENDING_SYNC_OPERATIONS,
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
  attachments: MedicalAttachmentRecord[];
  bodyAnnotations: BodyAnnotationRecord[];
  invoices: Invoice[];
  transactions: PaymentTransaction[];
  paymentMethods: PaymentMethodConfig[];
  custodyAccounts: CashCustodyAccount[];
  handovers: CashHandover[];
  auditLogs: AuditLogEntry[];
  pendingOperations: PendingSyncOperation[];
  technicalIssues: TechnicalIssue[];
  settings: ClinicSettings;
}

export const DEFAULT_CLINIC_SETTINGS: ClinicSettings = {
  id: 'clinic_default',
  selectedBodyModelId: 'standard-neutral',
  activeCurrency: 'EGP',
  enableLifestyleIntake: true,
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

const INITIAL_ROOMS: TreatmentRoomRecord[] = [
  {
    id: 'Room 1',
    name: 'Room 1',
    specialty: 'Orthopedic & Manual Bay',
    location: CLINIC_LOCATIONS[0],
    isActive: true,
  },
  {
    id: 'Room 2',
    name: 'Room 2',
    specialty: 'Sports & Rehab Gym',
    location: CLINIC_LOCATIONS[0],
    isActive: true,
  },
  {
    id: 'Home Visit',
    name: 'Home Visit',
    specialty: 'Mobile Home Rehabilitation',
    location: CLINIC_LOCATIONS[0],
    isActive: true,
  },
];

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

function openClinicDb(): Promise<IDBDatabase> {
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
    const req = indexedDB.open(DB_NAME, DB_VERSION);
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
        { name: STORES.MEDICAL_ATTACHMENTS, keyPath: 'id' },
        { name: STORES.INVOICES, keyPath: 'id' },
        { name: STORES.PAYMENTS, keyPath: 'id' },
        { name: STORES.PAYMENT_METHODS, keyPath: 'id' },
        { name: STORES.CASH_CUSTODY_ACCOUNTS, keyPath: 'id' },
        { name: STORES.CASH_HANDOVERS, keyPath: 'id' },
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

async function getRequiredCryptoKey(): Promise<CryptoKey> {
  try {
    return await getOrCreateLocalMasterKey();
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
  const [db, key] = await Promise.all([openClinicDb(), getRequiredCryptoKey()]);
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
  const [db, key] = await Promise.all([openClinicDb(), getRequiredCryptoKey()]);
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
  const db = await openClinicDb();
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
  attachments?: MedicalAttachmentRecord[];
  auditLogs?: AuditLogEntry[];
  pendingOperations?: PendingSyncOperation[];
}): Promise<void> {
  const [db, key] = await Promise.all([openClinicDb(), getRequiredCryptoKey()]);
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
  appointments?: Appointment[];
  attachments?: MedicalAttachmentRecord[];
  bodyAnnotations?: BodyAnnotationRecord[];
  invoices?: Invoice[];
  transactions?: PaymentTransaction[];
  paymentMethods?: PaymentMethodConfig[];
  custodyAccounts?: CashCustodyAccount[];
  handovers?: CashHandover[];
  auditLogs?: AuditLogEntry[];
  technicalIssues?: TechnicalIssue[];
  settings?: ClinicSettings;
}): Promise<void> {
  const [db, key] = await Promise.all([openClinicDb(), getRequiredCryptoKey()]);
  try {
    const writes: Array<[StoreName, unknown[]]> = [];
    if (serverData.patients?.length) writes.push([STORES.PATIENTS, serverData.patients]);
    if (serverData.therapists?.length) writes.push([STORES.THERAPISTS, serverData.therapists]);
    if (serverData.treatmentRooms?.length) {
      writes.push([STORES.TREATMENT_ROOMS, serverData.treatmentRooms]);
    }
    if (serverData.plans?.length) writes.push([STORES.TREATMENT_PLANS, serverData.plans]);
    if (serverData.planVersions?.length) {
      writes.push([STORES.TREATMENT_PLAN_VERSIONS, serverData.planVersions]);
    }
    if (serverData.sessions?.length) writes.push([STORES.TREATMENT_SESSIONS, serverData.sessions]);
    if (serverData.appointments?.length) writes.push([STORES.APPOINTMENTS, serverData.appointments]);
    if (serverData.attachments?.length) {
      writes.push([STORES.MEDICAL_ATTACHMENTS, serverData.attachments]);
    }
    if (serverData.bodyAnnotations?.length) {
      writes.push([STORES.BODY_ANNOTATIONS, serverData.bodyAnnotations]);
    }
    if (serverData.invoices?.length) writes.push([STORES.INVOICES, serverData.invoices]);
    if (serverData.transactions?.length) writes.push([STORES.PAYMENTS, serverData.transactions]);
    if (serverData.paymentMethods?.length) {
      writes.push([STORES.PAYMENT_METHODS, serverData.paymentMethods]);
    }
    if (serverData.custodyAccounts?.length) {
      writes.push([STORES.CASH_CUSTODY_ACCOUNTS, serverData.custodyAccounts]);
    }
    if (serverData.handovers?.length) writes.push([STORES.CASH_HANDOVERS, serverData.handovers]);
    if (serverData.auditLogs?.length) writes.push([STORES.AUDIT_LOGS, serverData.auditLogs]);
    if (serverData.technicalIssues?.length) {
      writes.push([STORES.TECHNICAL_ISSUES, serverData.technicalIssues]);
    }
    if (serverData.settings) writes.push([STORES.CLINIC_SETTINGS, [serverData.settings]]);

    for (const [store, records] of writes) {
      await writeStoreBatch(db, store, records, key);
    }
  } finally {
    db.close();
  }
}

export async function bootstrapClinicDatabase(): Promise<PersistedClinicSnapshot> {
  const [db, key] = await Promise.all([openClinicDb(), getRequiredCryptoKey()]);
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

    const existingPatients = await readStoreAll<Patient>(db, STORES.PATIENTS, key);

    // Seed ONLY on pristine initial database; never overwrite existing persisted user data.
    if (!seededMeta?.value && existingPatients.length === 0) {
      const initialAttachments: MedicalAttachmentRecord[] =
        INITIAL_PATIENTS.flatMap((pat) =>
          pat.documents.map((doc) => ({
            ...doc,
            patientId: pat.id,
          }))
        );

      await Promise.all([
        writeStoreBatch(db, STORES.PATIENTS, INITIAL_PATIENTS, key),
        writeStoreBatch(db, STORES.APPOINTMENTS, INITIAL_APPOINTMENTS, key),
        writeStoreBatch(db, STORES.THERAPISTS, INITIAL_THERAPISTS, key),
        writeStoreBatch(db, STORES.TREATMENT_ROOMS, INITIAL_ROOMS, key),
        writeStoreBatch(db, STORES.TREATMENT_PLANS, INITIAL_PLANS, key),
        writeStoreBatch(
          db,
          STORES.TREATMENT_PLAN_VERSIONS,
          INITIAL_PLANS.map((pl) => ({
            id: `pv-${pl.id}-v1`,
            planId: pl.id,
            patientId: pl.patientId,
            version: 1,
            title: pl.title,
            diagnosis: pl.diagnosis,
            packageName: pl.packageName,
            totalSessions: pl.totalSessions,
            frequency: pl.frequency ?? '3x weekly',
            goals: pl.goals,
            plannedInterventions: pl.plannedInterventions ?? 'Manual therapy & progressive therapeutic exercise',
            status: pl.status,
            changeSummary: 'Initial treatment plan baseline',
            updatedBy: 'Dr. Clara Chen',
            updatedAt: `${pl.startDate}T09:00:00.000Z`,
          })),
          key
        ),
        writeStoreBatch(db, STORES.TREATMENT_SESSIONS, INITIAL_SESSIONS, key),
        writeStoreBatch(db, STORES.MEDICAL_ATTACHMENTS, initialAttachments, key),
        writeStoreBatch(db, STORES.INVOICES, INITIAL_INVOICES, key),
        writeStoreBatch(db, STORES.PAYMENTS, INITIAL_TRANSACTIONS, key),
        writeStoreBatch(db, STORES.PAYMENT_METHODS, DEFAULT_PAYMENT_METHODS, key),
        writeStoreBatch(
          db,
          STORES.CASH_CUSTODY_ACCOUNTS,
          INITIAL_CUSTODY_ACCOUNTS,
          key
        ),
        writeStoreBatch(db, STORES.CASH_HANDOVERS, INITIAL_HANDOVERS, key),
        writeStoreBatch(db, STORES.CLINIC_SETTINGS, [DEFAULT_SETTINGS], key),
      ]);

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
      attachments,
      bodyAnnotations,
      invoices,
      transactions,
      paymentMethods,
      custodyAccounts,
      handovers,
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
      readStoreAll<MedicalAttachmentRecord>(db, STORES.MEDICAL_ATTACHMENTS, key),
      readStoreAll<BodyAnnotationRecord>(db, STORES.BODY_ANNOTATIONS, key),
      readStoreAll<Invoice>(db, STORES.INVOICES, key),
      readStoreAll<PaymentTransaction>(db, STORES.PAYMENTS, key),
      readStoreAll<PaymentMethodConfig>(db, STORES.PAYMENT_METHODS, key),
      readStoreAll<CashCustodyAccount>(db, STORES.CASH_CUSTODY_ACCOUNTS, key),
      readStoreAll<CashHandover>(db, STORES.CASH_HANDOVERS, key),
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
      attachments,
      bodyAnnotations: bodyAnnotations.sort((a, b) =>
        b.timestamp.localeCompare(a.timestamp)
      ),
      invoices,
      transactions,
      paymentMethods: paymentMethods.sort((a, b) => a.sortOrder - b.sortOrder),
      custodyAccounts,
      handovers,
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
    const db = await openClinicDb();
    const count = db.objectStoreNames.length;
    db.close();
    return { ok: count >= 14, storeCount: count };
  } catch {
    return { ok: false, storeCount: 0 };
  }
}

export async function clearAllLocalClinicData(): Promise<void> {
  await Promise.all([
    new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      req.onblocked = () => resolve();
    }),
    wipeKeystore(),
  ]);
}
