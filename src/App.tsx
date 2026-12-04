import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CalendarDays, ShieldAlert } from 'lucide-react';
import {
  Appointment,
  AppointmentStatus,
  AuditLogEntry,
  AuthSession,
  BodyAnatomicalRegionId,
  BodyAnnotationRecord,
  BodyModelId,
  BodyViewOrientation,
  CashCustodyAccount,
  CashHandover,
  ClinicSettings,
  ClinicalProgressNote,
  CollectionRequest,
  CurrencyCode,
  DensityMode,
  Invoice,
  LanguageDirection,
  MedicalAttachmentRecord,
  MedicalDocument,
  Patient,
  PatientRegistrationPayload,
  PaymentAllocation,
  PaymentMethod,
  PaymentMethodConfig,
  PaymentTransaction,
  PendingSyncOperation,
  RefundChannel,
  ScreenId,
  StaffUser,
  TechnicalIssue,
  TechnicalIssueStatus,
  Therapist,
  TherapistStatus,
  TreatmentPlan,
  TreatmentPlanVersion,
  TreatmentRoom,
  TreatmentSession,
  UserRole,
  VisitType,
} from './types/clinic';
import {
  CLINIC_EMPLOYEES,
  DEFAULT_PAYMENT_METHODS,
  EGP_TREATMENT_PACKAGES,
  TODAY_DATE,
} from './data/clinicSeed';
import {
  canAccessAdminSettings,
  canAccessCashier,
  canAccessFinancials,
  canAccessScreen,
  canAccessTechnicalMonitoring,
  canCloseCustody,
  canCollectPayments,
  canCreateInvoices,
  canIssueRefunds,
  canManageSuperAdminBillingSettings,
  canManageUsers,
  computeCustodyDeltaFromAllocations,
  computeCustodyReconciliation,
  computeInvoiceDiscount,
  computeReceptionSummary,
  computeUpdatedInvoiceTotals,
  detectAppointmentConflict,
  filterAppointments,
  findActiveOpenCustodyAccount,
  formatHourTime,
  getPaymentErrorMessage,
  projectClinicSettingsForRole,
  resolveEmployeeId,
  resolveInvoiceCurrency,
} from './utils/clinicLogic';
import {
  addCurrency,
  fromCents,
  generateReceiptNumber,
  toCents,
} from './utils/money';
import {
  createAuditLogEntry,
  createEntityId,
  createPendingOperation,
  deriveConnectivityStatus,
} from './utils/syncEngine';
import type { MoveFeedback } from './utils/appointmentCalendar';
import { canManageAppointmentFlow } from './utils/appointmentStatus';
import {
  atomicFinancialCommit,
  bootstrapClinicDatabase,
  ClinicPersistenceError,
  DEFAULT_CLINIC_SETTINGS,
  deleteEntityRecord,
  mergeServerSnapshotToIdb,
  putBodyAnnotation,
  putClinicSettings,
  putEntityRecord,
  putPendingOperation,
  putTechnicalIssue,
  STORES,
  inspectLegacyPendingOperationCount,
} from './db/indexedDb';
import { setActiveAccountId } from './db/accountContext';
import { fetchCurrentSession, logoutSession } from './services/authService';
import {
  pullServerState,
  syncPendingOperations,
} from './services/syncService';
import {
  buildTechnicalIssue,
  reportIssueToServer,
} from './services/monitoringService';
import { I18nProvider } from './i18n/I18nContext';
import { AppLocale, SCREEN_TITLES_BY_LOCALE } from './i18n/translations';
import { AuthGate } from './components/AuthGate';
import { ChangePasswordView } from './components/ChangePasswordView';
import {
  hasPermission,
  type PermissionOverrides,
} from './utils/permissions';
import { PhysioFullscreenLoader } from './components/ui/PhysioLoaders';
import { Sidebar } from './components/Sidebar';
import { TopHeader } from './components/TopHeader';
import { OverviewView } from './components/OverviewView';
import { MetricTiles } from './components/MetricTiles';
import { ReceptionBoard } from './components/ReceptionBoard';
import {
  PatientRegisterModal,
} from './components/PatientRegisterModal';
import { AppointmentsView } from './components/AppointmentsView';
import { PatientsEmrView } from './components/PatientsEmrView';
import { TreatmentSessionsView } from './components/TreatmentSessionsView';
import { DoctorWorkspaceView } from './components/DoctorWorkspaceView';
import { CashierView } from './components/CashierView';
import { CashCustodyView } from './components/CashCustodyView';
import { FinancialsView } from './components/FinancialsView';
import { SettingsView } from './components/SettingsView';
import { TechnicalMonitoringView } from './components/TechnicalMonitoringView';
import { UsersView } from './components/UsersView';
import { AuditLogView } from './components/AuditLogView';
import {
  EscPosBridgePreview,
  ReceiptPrintModal,
} from './components/ReceiptPrintModal';
import {
  ConflictResolutionAction,
  SyncStatusDrawer,
} from './components/SyncStatusDrawer';

function readStoredLocale(): AppLocale {
  try {
    const saved = window.localStorage.getItem('clinic-os-locale');
    return saved === 'ar' ? 'ar' : 'en';
  } catch {
    return 'en';
  }
}

function readStoredDarkMode(): boolean {
  try {
    return window.localStorage.getItem('clinic-os-dark') === 'true';
  } catch {
    return false;
  }
}

export default function App() {
  const [isHydrated, setIsHydrated] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [authSession, setAuthSession] = useState<AuthSession | null>(null);
  const [persistenceError, setPersistenceError] =
    useState<ClinicPersistenceError | null>(null);

  const [deviceId, setDeviceId] = useState('dev-pending');
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncDrawerOpen, setSyncDrawerOpen] = useState(false);

  const [activeScreen, setActiveScreen] = useState<ScreenId>('overview');
  /** Appointment to open in the calendar detail view after an Overview deep link. */
  const [focusedAppointmentId, setFocusedAppointmentId] = useState<string | null>(
    null
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<AppointmentStatus | 'all'>(
    'all'
  );
  const [density, setDensity] = useState<DensityMode>('standard');
  const [darkMode, setDarkMode] = useState<boolean>(readStoredDarkMode);
  const [locale, setLocale] = useState<AppLocale>(readStoredLocale);
  const direction: LanguageDirection = locale === 'ar' ? 'rtl' : 'ltr';
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [patients, setPatients] = useState<Patient[]>([]);
  const [therapists, setTherapists] = useState<Therapist[]>([]);
  const [plans, setPlans] = useState<TreatmentPlan[]>([]);
  const [planVersions, setPlanVersions] = useState<TreatmentPlanVersion[]>([]);
  const [sessions, setSessions] = useState<TreatmentSession[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [attachments, setAttachments] = useState<MedicalAttachmentRecord[]>([]);
  const [bodyAnnotations, setBodyAnnotations] = useState<BodyAnnotationRecord[]>(
    []
  );
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [transactions, setTransactions] = useState<PaymentTransaction[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodConfig[]>(
    DEFAULT_PAYMENT_METHODS
  );
  const [custodyAccounts, setCustodyAccounts] = useState<CashCustodyAccount[]>(
    []
  );
  const [handovers, setHandovers] = useState<CashHandover[]>([]);
  const [collectionRequests, setCollectionRequests] = useState<CollectionRequest[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [pendingOperations, setPendingOperations] = useState<
    PendingSyncOperation[]
  >([]);
  const [quarantinedLegacyOperationCount, setQuarantinedLegacyOperationCount] =
    useState(0);
  const [technicalIssues, setTechnicalIssues] = useState<TechnicalIssue[]>([]);
  const [staffUsers, setStaffUsers] = useState<StaffUser[]>([]);
  const [clinicSettings, setClinicSettings] = useState<ClinicSettings>(
    DEFAULT_CLINIC_SETTINGS
  );

  const [liveStatus, setLiveStatus] = useState<TherapistStatus>('in-session');
  const [selectedPatientId, setSelectedPatientId] = useState<string>('');
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [selectedCashierSessionId, setSelectedCashierSessionId] =
    useState<string>('');
  const [receiptModalTx, setReceiptModalTx] =
    useState<PaymentTransaction | null>(null);
  const [registerModal, setRegisterModal] = useState<{
    open: boolean;
    mode: 'quick' | 'walk-in';
  }>({ open: false, mode: 'walk-in' });

  const deviceIdRef = useRef(deviceId);
  deviceIdRef.current = deviceId;
  const pendingOpsRef = useRef(pendingOperations);
  pendingOpsRef.current = pendingOperations;
  const processedFinancialKeysRef = useRef<Set<string>>(new Set());
  const processedPaymentResultsRef = useRef<Map<string, PaymentTransaction>>(new Map());
  const syncInFlightRef = useRef(false);
  const reportingErrorRef = useRef(false);

  const currentUser = authSession?.user ?? null;
  const currentRole = currentUser?.role ?? 'therapist';
  const userPermissions = currentUser?.permissions ?? null;
  const canCreateUsers = Boolean(currentUser && canManageUsers(currentRole));
  const canChangeRoles = canCreateUsers;
  const canManagePermissions = Boolean(
    currentUser &&
      (canManageUsers(currentRole) ||
        hasPermission(currentRole, userPermissions, 'rolesPermissions', 'manage'))
  );
  const canViewStaffDirectory = Boolean(
    currentUser &&
      (canManagePermissions ||
        hasPermission(currentRole, userPermissions, 'staff', 'view'))
  );
  const canCollect = canCollectPayments(
    currentRole,
    clinicSettings.paymentPermissions,
    currentUser?.id
  );

  const captureTechnicalIssue = useCallback(
    (params: {
      category: TechnicalIssue['category'];
      severity: TechnicalIssue['severity'];
      module: string;
      description: string;
      errorCode: string;
    }) => {
      if (reportingErrorRef.current) return;
      reportingErrorRef.current = true;
      try {
        const issue = buildTechnicalIssue({
          ...params,
          deviceId: deviceIdRef.current,
        });
        setTechnicalIssues((prev) => [issue, ...prev.slice(0, 199)]);
        void putTechnicalIssue(issue).catch(() => {});
        void reportIssueToServer(issue);
      } finally {
        reportingErrorRef.current = false;
      }
    },
    []
  );

  // Global error & unhandled rejection telemetry (scrubbed of PHI/secrets)
  useEffect(() => {
    const onWindowError = (event: ErrorEvent) => {
      captureTechnicalIssue({
        category: 'Runtime',
        severity: 'High',
        module: event.filename ? event.filename.split('/').pop() || 'window' : 'window',
        description: event.message || 'Unhandled runtime exception',
        errorCode: 'ERR_RUNTIME_EXCEPTION',
      });
    };
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason =
        event.reason instanceof Error
          ? event.reason.message
          : String(event.reason ?? 'Unhandled promise rejection');
      captureTechnicalIssue({
        category: 'Runtime',
        severity: 'Medium',
        module: 'promise',
        description: reason,
        errorCode: 'ERR_UNHANDLED_REJECTION',
      });
    };
    window.addEventListener('error', onWindowError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    return () => {
      window.removeEventListener('error', onWindowError);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
    };
  }, [captureTechnicalIssue]);

  const applyServerSnapshot = useCallback(
    async (role: AuthSession['user']['role']) => {
      try {
        const serverData = await pullServerState();
        if (!serverData) return;
        const allowFinancial = canAccessFinancials(role);
        const sanitized = {
          ...serverData,
          invoices: allowFinancial ? serverData.invoices : [],
          transactions: allowFinancial ? serverData.transactions : [],
          custodyAccounts: allowFinancial ? serverData.custodyAccounts : [],
          handovers: allowFinancial ? serverData.handovers : [],
          collectionRequests: serverData.collectionRequests ?? [],
          technicalIssues: canAccessTechnicalMonitoring(role)
            ? serverData.technicalIssues
            : [],
        };

        await mergeServerSnapshotToIdb(sanitized).catch(() => {});

        setPatients(sanitized.patients);
        setTherapists(sanitized.therapists);
        setPlans(sanitized.plans);
        setPlanVersions(sanitized.planVersions ?? []);
        setSessions(sanitized.sessions);
        setAppointments(sanitized.appointments);
        setAttachments(sanitized.attachments);
        setBodyAnnotations(sanitized.bodyAnnotations);
        setInvoices(sanitized.invoices);
        setTransactions(sanitized.transactions);
        if (sanitized.paymentMethods && sanitized.paymentMethods.length > 0) {
          setPaymentMethods(sanitized.paymentMethods);
        }
        setCustodyAccounts(sanitized.custodyAccounts);
        setHandovers(sanitized.handovers);
        setCollectionRequests(sanitized.collectionRequests);
        setAuditLogs(sanitized.auditLogs);
        setTechnicalIssues(sanitized.technicalIssues);
        if (sanitized.settings) {
          setClinicSettings(projectClinicSettingsForRole(sanitized.settings, role));
        }

        setSelectedPatientId((prev) =>
          prev && sanitized.patients.some((p) => p.id === prev)
            ? prev
            : sanitized.patients[0]?.id ?? ''
        );
        setSelectedSessionId((prev) =>
          prev && sanitized.sessions.some((s) => s.id === prev)
            ? prev
            : (sanitized.sessions.find((s) => s.status === 'in-session') ??
                sanitized.sessions[0])?.id ?? ''
        );
        setSelectedCashierSessionId((prev) =>
          prev && sanitized.sessions.some((s) => s.id === prev)
            ? prev
            : sanitized.sessions.find((s) => s.status === 'completed')?.id ?? ''
        );
      } catch (err) {
        captureTechnicalIssue({
          category: 'Sync',
          severity: 'Medium',
          module: 'pullServerState',
          description:
            err instanceof Error
              ? err.message
              : 'Failed to synchronize state from clinic server.',
          errorCode: 'ERR_SYNC_PULL',
        });
      }
    },
    [captureTechnicalIssue]
  );

  const runSync = useCallback(
    async (opsOverride?: PendingSyncOperation[]) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return null;
      }
      if (!authSession || syncInFlightRef.current) return null;
      syncInFlightRef.current = true;
      setIsSyncing(true);
      let syncResult: Awaited<ReturnType<typeof syncPendingOperations>> | null = null;
      try {
        const targetOps = opsOverride ?? pendingOpsRef.current;
        const result = await syncPendingOperations(
          deviceIdRef.current,
          authSession.user.id,
          targetOps
        );
        syncResult = result;
        pendingOpsRef.current = result.operations;
        setPendingOperations(result.operations);
        if (result.errorMessage) {
          captureTechnicalIssue({
            category: 'Sync',
            severity: 'Medium',
            module: 'syncPendingOperations',
            description: result.errorMessage,
            errorCode: 'ERR_SYNC_PUSH',
          });
        } else if (result.pushedCount > 0) {
          await applyServerSnapshot(authSession.user.role);
        }
      } finally {
        syncInFlightRef.current = false;
        setIsSyncing(false);
      }
      return syncResult;
    },
    [applyServerSnapshot, authSession, captureTechnicalIssue]
  );

  // Hydrate encrypted IndexedDB + check active HTTP-only server session
  useEffect(() => {
    let active = true;

    const boot = async () => {
      try {
        const session = await fetchCurrentSession().catch(() => null);
        if (!active) return;

        const legacyPendingCount = await inspectLegacyPendingOperationCount().catch(() => 0);
        if (!active) return;
        setQuarantinedLegacyOperationCount(legacyPendingCount);

        if (!session) {
          setActiveAccountId(null);
          const anonymousDeviceId = createEntityId('dev');
          setDeviceId(anonymousDeviceId);
          deviceIdRef.current = anonymousDeviceId;
          setPatients([]);
          setTherapists([]);
          setPlans([]);
          setPlanVersions([]);
          setSessions([]);
          setAppointments([]);
          setAttachments([]);
          setBodyAnnotations([]);
          setPendingOperations([]);
          pendingOpsRef.current = [];
          setAuditLogs([]);
          setInvoices([]);
          setTransactions([]);
          setCustodyAccounts([]);
          setHandovers([]);
          setTechnicalIssues([]);
          return;
        }

        setActiveAccountId(session.user.id);
        const snapshot = await bootstrapClinicDatabase();
        if (!active) return;

        setDeviceId(snapshot.deviceId);
        deviceIdRef.current = snapshot.deviceId;
        setPatients(snapshot.patients);
        setTherapists(snapshot.therapists);
        setPlans(snapshot.plans);
        setPlanVersions(snapshot.planVersions ?? []);
        setSessions(snapshot.sessions);
        setAppointments(snapshot.appointments);
        setAttachments(snapshot.attachments);
        setBodyAnnotations(snapshot.bodyAnnotations);
        setPaymentMethods(
          snapshot.paymentMethods?.length
            ? snapshot.paymentMethods
            : DEFAULT_PAYMENT_METHODS
        );
        setAuditLogs(snapshot.auditLogs);
        setCollectionRequests(snapshot.collectionRequests ?? []);
        setPendingOperations(snapshot.pendingOperations);
        pendingOpsRef.current = snapshot.pendingOperations;
        setClinicSettings(snapshot.settings);

        for (const op of snapshot.pendingOperations) {
          if (op.idempotencyKey) {
            processedFinancialKeysRef.current.add(op.idempotencyKey);
          }
        }

        const primaryTherapist = snapshot.therapists[0];
        if (primaryTherapist) setLiveStatus(primaryTherapist.status);
        if (snapshot.patients[0]) setSelectedPatientId(snapshot.patients[0].id);
        const preferredSession =
          snapshot.sessions.find((s) => s.status === 'in-session') ??
          snapshot.sessions[0];
        if (preferredSession) setSelectedSessionId(preferredSession.id);
        const preferredCashierSession = snapshot.sessions.find(
          (s) => s.status === 'completed'
        );
        if (preferredCashierSession) {
          setSelectedCashierSessionId(preferredCashierSession.id);
        }

        const allowFinancial = canAccessFinancials(session.user.role);
        setAuthSession(session);
        setInvoices(allowFinancial ? snapshot.invoices : []);
        setTransactions(allowFinancial ? snapshot.transactions : []);
        setCustodyAccounts(allowFinancial ? snapshot.custodyAccounts : []);
        setHandovers(allowFinancial ? snapshot.handovers : []);
        setTechnicalIssues(
          canAccessTechnicalMonitoring(session.user.role)
            ? snapshot.technicalIssues
            : []
        );
        if (!canAccessScreen(session.user.role, activeScreen)) {
          setActiveScreen('overview');
        }
        if (
          !session.user.mustChangePassword &&
          (typeof navigator === 'undefined' || navigator.onLine)
        ) {
          await applyServerSnapshot(session.user.role);
        }
      } catch (err) {
        if (err instanceof ClinicPersistenceError) {
          setPersistenceError(err);
        } else {
          captureTechnicalIssue({
            category: 'IndexedDB',
            severity: 'Critical',
            module: 'bootstrapClinicDatabase',
            description:
              err instanceof Error
                ? err.message
                : 'Failed to initialize encrypted Clinic OS storage.',
            errorCode: 'ERR_IDB_BOOTSTRAP',
          });
        }
      } finally {
        if (active) {
          setIsHydrated(true);
          setAuthChecked(true);
        }
      }
    };

    void boot();
    return () => {
      active = false;
    };
  }, [applyServerSnapshot, captureTechnicalIssue]);

  // Monitor online/offline transitions and trigger sync on reconnect
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      void runSync();
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [runSync]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      window.localStorage.setItem('clinic-os-dark', String(darkMode));
    } catch {
      // ignore
    }
  }, [darkMode]);

  useEffect(() => {
    document.documentElement.dir = direction;
    document.documentElement.lang = locale;
    try {
      window.localStorage.setItem('clinic-os-locale', locale);
    } catch {
      // ignore
    }
  }, [direction, locale]);

  useEffect(() => {
    if (authSession && !canAccessScreen(authSession.user.role, activeScreen)) {
      setActiveScreen('overview');
    }
  }, [authSession, activeScreen]);

  const handleAuthenticated = async (session: AuthSession) => {
    setActiveAccountId(session.user.id);
    const snapshot = await bootstrapClinicDatabase();
    const allowFinancial = canAccessFinancials(session.user.role);
    setDeviceId(snapshot.deviceId);
    deviceIdRef.current = snapshot.deviceId;
    setPatients(snapshot.patients);
    setTherapists(snapshot.therapists);
    setPlans(snapshot.plans);
    setPlanVersions(snapshot.planVersions);
    setSessions(snapshot.sessions);
    setAppointments(snapshot.appointments);
    setAttachments(snapshot.attachments);
    setBodyAnnotations(snapshot.bodyAnnotations);
    setPendingOperations(snapshot.pendingOperations);
    pendingOpsRef.current = snapshot.pendingOperations;
    setAuditLogs(snapshot.auditLogs);
    setClinicSettings(snapshot.settings);
    setInvoices(allowFinancial ? snapshot.invoices : []);
    setTransactions(allowFinancial ? snapshot.transactions : []);
    setCustodyAccounts(allowFinancial ? snapshot.custodyAccounts : []);
    setHandovers(allowFinancial ? snapshot.handovers : []);
    setTechnicalIssues(
      canAccessTechnicalMonitoring(session.user.role)
        ? snapshot.technicalIssues
        : []
    );
    setAuthSession(session);
    if (!canAccessScreen(session.user.role, activeScreen)) {
      setActiveScreen('overview');
    }
    if (!session.user.mustChangePassword) {
      await applyServerSnapshot(session.user.role);
      if (
        (typeof navigator === 'undefined' || navigator.onLine) &&
        pendingOpsRef.current.some(
          (op) => op.status === 'pending' || op.status === 'error'
        )
      ) {
        await runSync(pendingOpsRef.current);
      }
    }
  };

  const handleLogout = async () => {
    await logoutSession(deviceIdRef.current);
    setAuthSession(null);
    setActiveAccountId(null);
    setActiveScreen('overview');
    setPatients([]);
    setTherapists([]);
    setPlans([]);
    setPlanVersions([]);
    setSessions([]);
    setAppointments([]);
    setAttachments([]);
    setBodyAnnotations([]);
    setPendingOperations([]);
    pendingOpsRef.current = [];
    setAuditLogs([]);
    setInvoices([]);
    setTransactions([]);
    setCustodyAccounts([]);
    setHandovers([]);
    setTechnicalIssues([]);
    setReceiptModalTx(null);
    setSyncDrawerOpen(false);
  };

  const requestLogout = () => {
    void handleLogout();
  };

  const recordAuditAndOutbox = useCallback(
    async (
      audit: Omit<AuditLogEntry, 'id' | 'timestamp' | 'deviceId'>,
      operations: Array<{
        entityType: PendingSyncOperation['entityType'];
        entityId: string;
        operationType: PendingSyncOperation['operationType'];
        payload: unknown;
        idempotencyKey?: string;
      }>,
      syncNow = true
    ) => {
      const devId = deviceIdRef.current;
      const auditEntry = createAuditLogEntry({
        ...audit,
        actorRole: currentUser?.role ?? 'system',
        result: audit.result ?? 'Success',
        deviceId: devId,
      });

      setAuditLogs((prev) => [auditEntry, ...prev]);
      await putEntityRecord(STORES.AUDIT_LOGS, auditEntry).catch(() => {});

      const createdOps = operations.map((op) =>
        createPendingOperation({
          ...op,
          deviceId: devId,
        })
      );

      const nextOps = [...createdOps, ...pendingOpsRef.current];
      pendingOpsRef.current = nextOps;
      setPendingOperations(nextOps);

      for (const op of createdOps) {
        await putPendingOperation(op).catch(() => {});
      }

      const syncResult =
        syncNow && (typeof navigator === 'undefined' || navigator.onLine)
          ? await runSync(nextOps)
          : null;
      const createdIds = new Set(createdOps.map((op) => op.operationId));
      return syncResult
        ? syncResult.operationOutcomes
            .filter((outcome) => createdIds.has(outcome.operationId))
            .map((outcome) => ({
              status: outcome.status,
              error: outcome.error,
            }))
        : createdOps.map(() => ({ status: 'queued' as const }));
    },
    [currentUser?.role, runSync]
  );

  const patientsById = useMemo(
    () => Object.fromEntries(patients.map((p) => [p.id, p])),
    [patients]
  );

  const therapistsById = useMemo(
    () => Object.fromEntries(therapists.map((t) => [t.id, t])),
    [therapists]
  );

  const plansById = useMemo(
    () => Object.fromEntries(plans.map((pl) => [pl.id, pl])),
    [plans]
  );

  const summary = useMemo(
    () => computeReceptionSummary(appointments, therapists, TODAY_DATE),
    [appointments, therapists]
  );

  const todaysFilteredAppointments = useMemo(
    () =>
      filterAppointments(appointments, patientsById, therapistsById, {
        date: TODAY_DATE,
        status: statusFilter,
        query: searchQuery,
      }),
    [appointments, patientsById, therapistsById, statusFilter, searchQuery]
  );

  const waitingAppointments = useMemo(
    () =>
      appointments.filter(
        (a) =>
          a.date === TODAY_DATE &&
          (a.status === 'waiting' || a.status === 'checked-in')
      ),
    [appointments]
  );

  const connectivityStatus = useMemo(
    () => deriveConnectivityStatus(isOnline, pendingOperations),
    [isOnline, pendingOperations]
  );

  const pendingSyncCount = useMemo(
    () =>
      pendingOperations.filter(
        (op) => op.status === 'pending' || op.status === 'error'
      ).length,
    [pendingOperations]
  );

  const conflictCount = useMemo(
    () => pendingOperations.filter((op) => op.status === 'conflict').length,
    [pendingOperations]
  );

  const handleRegisterPatient = (payload: PatientRegistrationPayload) => {
    setPatients((prev) => [payload.patient, ...prev]);
    setSelectedPatientId(payload.patient.id);
    void putEntityRecord(STORES.PATIENTS, payload.patient);

    const outboxBatch: Array<{
      entityType: PendingSyncOperation['entityType'];
      entityId: string;
      operationType: PendingSyncOperation['operationType'];
      payload: unknown;
      idempotencyKey?: string;
    }> = [
      {
        entityType: 'patient',
        entityId: payload.patient.id,
        operationType: 'create',
        payload: { patient: payload.patient },
      },
    ];

    if (payload.initialBodyAnnotation) {
      const initialMarker: BodyAnnotationRecord = {
        ...payload.initialBodyAnnotation,
        id: createEntityId('bann'),
        patientId: payload.patient.id,
        annotationType: 'initial',
        clinicianId: currentUser?.id ?? 'usr-intake',
        clinicianName: currentUser?.displayName ?? 'Intake Clinician',
        timestamp: new Date().toISOString(),
        date: payload.patient.registeredAt || TODAY_DATE,
      };
      setBodyAnnotations((prev) => [initialMarker, ...prev]);
      void putBodyAnnotation(initialMarker);
      outboxBatch.push({
        entityType: 'body_annotation',
        entityId: initialMarker.id,
        operationType: 'create',
        payload: { annotation: initialMarker },
        idempotencyKey: `bann:${initialMarker.id}`,
      });
    }

    let createdPlanId: string | undefined;
    if (payload.initialPlan) {
      const nowIso = new Date().toISOString();
      createdPlanId = createEntityId('plan');
      const planWithVer: TreatmentPlan = {
        id: createdPlanId,
        patientId: payload.patient.id,
        therapistId: payload.initialPlan.therapistId,
        title: payload.initialPlan.title,
        diagnosis: payload.patient.diagnosis,
        packageName: payload.initialPlan.packageName,
        totalSessions: payload.initialPlan.totalSessions,
        frequency: payload.initialPlan.frequency,
        goals: payload.initialPlan.goals,
        plannedInterventions: payload.initialPlan.plannedInterventions,
        currentVersion: 1,
        status: 'Active',
        startDate: payload.initialPlan.startDate || TODAY_DATE,
      };
      const v1: TreatmentPlanVersion = {
        id: createEntityId('tpv'),
        planId: planWithVer.id,
        patientId: planWithVer.patientId,
        version: 1,
        title: planWithVer.title,
        diagnosis: planWithVer.diagnosis,
        packageName: planWithVer.packageName,
        totalSessions: planWithVer.totalSessions,
        frequency: planWithVer.frequency ?? '',
        goals: planWithVer.goals,
        plannedInterventions: planWithVer.plannedInterventions ?? '',
        status: planWithVer.status,
        changeSummary: 'Initial treatment plan created during patient intake',
        updatedBy: currentUser?.displayName ?? 'Intake Clinician',
        updatedAt: nowIso,
      };
      setPlans((prev) => [planWithVer, ...prev]);
      setPlanVersions((prev) => [v1, ...prev]);
      void putEntityRecord(STORES.TREATMENT_PLANS, planWithVer);
      void putEntityRecord(STORES.TREATMENT_PLAN_VERSIONS, v1);
      outboxBatch.push({
        entityType: 'treatment_plan',
        entityId: planWithVer.id,
        operationType: 'create',
        payload: { plan: planWithVer, version: v1 },
        idempotencyKey: `plan:${planWithVer.id}:v1`,
      });
    }

    if (payload.walkInAppointment) {
      const apptId = createEntityId('appt');
      const sessionId = createEntityId('sess');
      const { therapistId, visitType, room, startHour, durationMinutes } =
        payload.walkInAppointment;

      const newAppt: Appointment = {
        id: apptId,
        patientId: payload.patient.id,
        therapistId,
        treatmentPlanId: createdPlanId,
        sessionId,
        date: TODAY_DATE,
        startHour,
        durationMinutes,
        visitType,
        room,
        status: 'checked-in',
        reason: `Walk-In Initial Assessment — ${payload.patient.diagnosis}`,
        isWalkIn: true,
      };

      const newSession: TreatmentSession = {
        id: sessionId,
        appointmentId: apptId,
        patientId: payload.patient.id,
        therapistId,
        treatmentPlanId: createdPlanId,
        date: TODAY_DATE,
        startTime: formatHourTime(startHour),
        visitType,
        room,
        status: 'checked-in',
        painScoreBefore: payload.patient.painBaselineVas ?? 5,
        treatmentDetails: `Initial evaluation for ${payload.patient.diagnosis}`,
        therapistNotes: 'Walk-in patient checked in at reception.',
        patientProgress: 'Baseline intake',
        followUpRecommendation: 'Establish treatment plan after evaluation.',
      };

      setAppointments((prev) => [newAppt, ...prev]);
      setSessions((prev) => [newSession, ...prev]);
      void putEntityRecord(STORES.APPOINTMENTS, newAppt);
      void putEntityRecord(STORES.TREATMENT_SESSIONS, newSession);

      outboxBatch.push(
        {
          entityType: 'appointment',
          entityId: newAppt.id,
          operationType: 'create',
          payload: { appointment: newAppt },
        },
        {
          entityType: 'treatment_session',
          entityId: newSession.id,
          operationType: 'create',
          payload: { session: newSession },
        }
      );
    }

    void recordAuditAndOutbox(
      {
        actor: currentUser?.displayName ?? 'Reception Desk',
        entityType: 'patient',
        entityId: payload.patient.id,
        action: 'create',
        summary: `Registered patient ${payload.patient.name} (${payload.patient.patientCode})${
          payload.initialPlan ? ' + treatment plan v1' : ''
        }${payload.walkInAppointment ? ' + walk-in check-in' : ''}`,
      },
      outboxBatch
    );
  };

  const handleBookAppointment = (appt: Appointment) => {
    const sessionId = createEntityId('sess');
    const linkedAppt: Appointment = { ...appt, sessionId };
    const newSession: TreatmentSession = {
      id: sessionId,
      appointmentId: appt.id,
      patientId: appt.patientId,
      therapistId: appt.therapistId,
      treatmentPlanId: appt.treatmentPlanId,
      date: appt.date,
      startTime: formatHourTime(appt.startHour),
      visitType: appt.visitType,
      room: appt.room,
      status: 'scheduled',
      painScoreBefore: 4,
      treatmentDetails: appt.reason,
      therapistNotes: 'Scheduled physiotherapy session.',
      patientProgress: 'Pending session start.',
      followUpRecommendation: 'Review progress post-session.',
    };

    setAppointments((prev) => [...prev, linkedAppt]);
    setSessions((prev) => [...prev, newSession]);
    void putEntityRecord(STORES.APPOINTMENTS, linkedAppt);
    void putEntityRecord(STORES.TREATMENT_SESSIONS, newSession);

    void recordAuditAndOutbox(
      {
        actor: currentUser?.displayName ?? 'Reception Desk',
        entityType: 'appointment',
        entityId: linkedAppt.id,
        action: 'create',
        summary: `Booked ${linkedAppt.room} on ${linkedAppt.date} at ${formatHourTime(
          linkedAppt.startHour
        )}`,
      },
      [
        {
          entityType: 'appointment',
          entityId: linkedAppt.id,
          operationType: 'create',
          payload: { appointment: linkedAppt },
        },
        {
          entityType: 'treatment_session',
          entityId: newSession.id,
          operationType: 'create',
          payload: { session: newSession },
        },
      ]
    );
  };

  const handleRescheduleAppointment = async (
    apptId: string,
    updates: {
      date: string;
      startHour: number;
      durationMinutes?: number;
      therapistId: string;
      room: TreatmentRoom;
      visitType: VisitType;
    }
  ): Promise<MoveFeedback> => {
    const existingAppt = appointments.find((a) => a.id === apptId);
    if (!existingAppt) return { status: 'error', error: 'Appointment not found.' };
    const originalSessions = sessions.filter((s) => s.appointmentId === apptId);
    const updatedAppt = { ...existingAppt, ...updates };

    const updatedSessions: TreatmentSession[] = originalSessions.map((s) => ({
      ...s,
      date: updates.date,
      startTime: formatHourTime(updates.startHour),
      therapistId: updates.therapistId,
      room: updates.room,
      visitType: updates.visitType,
    }));

    // Optimistic update; the authoritative result is the server push outcome.
    setAppointments((prev) =>
      prev.map((a) => (a.id === apptId ? { ...a, ...updates } : a))
    );
    void putEntityRecord(STORES.APPOINTMENTS, updatedAppt);
    setSessions((prev) =>
      prev.map((s) => updatedSessions.find((next) => next.id === s.id) ?? s)
    );
    for (const session of updatedSessions) {
      void putEntityRecord(STORES.TREATMENT_SESSIONS, session);
    }

    const outcomes = await recordAuditAndOutbox(
      {
        actor: currentUser?.displayName ?? 'Reception Desk',
        entityType: 'appointment',
        entityId: apptId,
        action: 'update',
        summary: `Rescheduled appointment ${apptId.slice(0, 12)} to ${
          updates.date
        } ${formatHourTime(updates.startHour)} (${updates.room})`,
      },
      [
        {
          entityType: 'appointment',
          entityId: apptId,
          operationType: 'update',
          payload: { appointment: updatedAppt },
        },
        ...updatedSessions.map((s) => ({
          entityType: 'treatment_session' as const,
          entityId: s.id,
          operationType: 'update' as const,
          payload: { session: s },
        })),
      ]
    );

    const outcome = outcomes[0] ?? { status: 'queued' as const };
    const rejected =
      outcome.status === 'conflict' ||
      outcome.status === 'rejected' ||
      outcome.status === 'error';

    // The server did not accept the move. Restore the original appointment and
    // linked sessions locally so the UI never shows an unconfirmed change.
    // The conflicting operation stays in the outbox for explicit resolution.
    if (rejected) {
      setAppointments((prev) =>
        prev.map((a) => (a.id === apptId ? existingAppt : a))
      );
      void putEntityRecord(STORES.APPOINTMENTS, existingAppt);
      setSessions((prev) =>
        prev.map((s) => originalSessions.find((original) => original.id === s.id) ?? s)
      );
      for (const original of originalSessions) {
        void putEntityRecord(STORES.TREATMENT_SESSIONS, original);
      }
    }

    return outcome;
  };

  const handleUpdateAppointmentStatus = (
    apptId: string,
    status: AppointmentStatus
  ) => {
    const existingAppt = appointments.find((a) => a.id === apptId);
    const updatedAppt = existingAppt ? { ...existingAppt, status } : null;

    setAppointments((prev) =>
      prev.map((a) => (a.id === apptId ? { ...a, status } : a))
    );
    if (updatedAppt) {
      void putEntityRecord(STORES.APPOINTMENTS, updatedAppt);
    }

    if (status === 'cancelled') {
      // Keep linked sessions as historical records. Deleting them locally
      // would be restored by the next server snapshot because cancellation is
      // authoritative on the appointment, not on the treatment session.
      if (updatedAppt) {
        void recordAuditAndOutbox(
          {
            actor: currentUser?.displayName ?? 'Reception Desk',
            entityType: 'appointment',
            entityId: apptId,
            action: 'status_change',
            summary: `Cancelled appointment ${apptId.slice(0, 12)}`,
          },
          [
            {
              entityType: 'appointment',
              entityId: apptId,
              operationType: 'status_change',
              payload: { appointment: updatedAppt },
            },
          ]
        );
      }
      return;
    }

    // Reception confirmation/lateness are operational states; the clinical
    // session remains scheduled until the patient is actually checked in.
    const mappedSessionStatus: TreatmentSession['status'] =
      status === 'waiting'
        ? 'checked-in'
        : status === 'confirmed' || status === 'late'
          ? 'scheduled'
          : status;

    const nowTime = new Date().toTimeString().slice(0, 5);
    const updatedSessions: TreatmentSession[] = [];
    setSessions((prev) =>
      prev.map((s) => {
        if (s.appointmentId !== apptId) return s;
        const nextSess: TreatmentSession = {
          ...s,
          status: mappedSessionStatus,
          endTime:
            mappedSessionStatus === 'completed'
              ? s.endTime ?? nowTime
              : s.endTime,
        };
        updatedSessions.push(nextSess);
        void putEntityRecord(STORES.TREATMENT_SESSIONS, nextSess);
        return nextSess;
      })
    );

    if (updatedAppt) {
      void recordAuditAndOutbox(
        {
          actor: currentUser?.displayName ?? 'Reception Desk',
          entityType: 'appointment',
          entityId: apptId,
          action: 'status_change',
          summary: `Appointment ${apptId.slice(0, 12)} status -> ${status}`,
        },
        [
          {
            entityType: 'appointment',
            entityId: apptId,
            operationType: 'update',
            payload: { appointment: updatedAppt },
          },
          ...updatedSessions.map((s) => ({
            entityType: 'treatment_session' as const,
            entityId: s.id,
            operationType: 'update' as const,
            payload: { session: s },
          })),
        ]
      );
    }
  };

  const handleUpdateSession = (
    sessionId: string,
    updates: Partial<TreatmentSession>
  ) => {
    const targetSession = sessions.find((s) => s.id === sessionId);
    const nextSession = targetSession ? { ...targetSession, ...updates } : null;

    setSessions((prev) =>
      prev.map((s) => (s.id === sessionId ? { ...s, ...updates } : s))
    );
    if (nextSession) {
      void putEntityRecord(STORES.TREATMENT_SESSIONS, nextSession);
    }

    let linkedAppt: Appointment | null = null;
    if (updates.status && targetSession) {
      const nextApptStatus: AppointmentStatus = updates.status;
      setAppointments((prev) =>
        prev.map((a) => {
          if (a.id === targetSession.appointmentId || a.sessionId === sessionId) {
            linkedAppt = { ...a, status: nextApptStatus };
            void putEntityRecord(STORES.APPOINTMENTS, linkedAppt);
            return linkedAppt;
          }
          return a;
        })
      );
    }

    if (nextSession) {
      // Auditing snapshots keep the original clinical documentation readable
      // even when an authorized clinician amends a completed session.
      const documentationSnapshot = (session: TreatmentSession) =>
        JSON.stringify({
          status: session.status,
          endTime: session.endTime,
          painScoreBefore: session.painScoreBefore,
          painScoreAfter: session.painScoreAfter,
          treatmentDetails: session.treatmentDetails,
          therapistNotes: session.therapistNotes,
          patientProgress: session.patientProgress,
          progressStatus: session.progressStatus,
          progressNote: session.progressNote,
          followUpRecommendation: session.followUpRecommendation,
          documentedBy: session.documentedBy,
          documentedAt: session.documentedAt,
        });

      const outbox: Array<{
        entityType: PendingSyncOperation['entityType'];
        entityId: string;
        operationType: PendingSyncOperation['operationType'];
        payload: unknown;
      }> = [
        {
          entityType: 'treatment_session',
          entityId: sessionId,
          operationType: 'update',
          payload: { session: nextSession },
        },
      ];
      if (linkedAppt) {
        outbox.push({
          entityType: 'appointment',
          entityId: (linkedAppt as Appointment).id,
          operationType: 'update',
          payload: { appointment: linkedAppt },
        });
      }

      void recordAuditAndOutbox(
        {
          actor: currentUser?.displayName ?? 'Treating Physiotherapist',
          entityType: 'treatment_session',
          entityId: sessionId,
          action: 'update',
          summary: `${
            targetSession?.status === 'completed'
              ? 'Amended completed treatment session'
              : 'Updated treatment session'
          } ${sessionId.slice(0, 12)} (${nextSession.status})`,
          beforeValue: targetSession
            ? documentationSnapshot(targetSession)
            : undefined,
          afterValue: documentationSnapshot(nextSession),
        },
        outbox
      );
    }
  };

  const handleUpdateTherapistStatus = (
    therapistId: string,
    status: TherapistStatus
  ) => {
    setTherapists((prev) =>
      prev.map((t) => {
        if (t.id !== therapistId) return t;
        const next = { ...t, status };
        void putEntityRecord(STORES.THERAPISTS, next);
        return next;
      })
    );
    if (therapistId === (currentUser?.therapistId ?? 'ther-1')) {
      setLiveStatus(status);
    }
  };

  const handleChangeLiveStatus = (status: TherapistStatus) => {
    const targetTherapistId = currentUser?.therapistId ?? 'ther-1';
    setLiveStatus(status);
    setTherapists((prev) =>
      prev.map((t) => {
        if (t.id !== targetTherapistId) return t;
        const next = { ...t, status };
        void putEntityRecord(STORES.THERAPISTS, next);
        return next;
      })
    );
  };

  const handleJumpToPatient = (patientId: string) => {
    setSelectedPatientId(patientId);
    setActiveScreen('patients');
  };

  const handleSelectScreen = (screen: ScreenId) => {
    if (!canAccessScreen(currentRole, screen)) {
      captureTechnicalIssue({
        category: 'Auth',
        severity: 'Medium',
        module: 'Sidebar.onSelectScreen',
        description: `Blocked unauthorized navigation to '${screen}' by role '${currentRole}'`,
        errorCode: 'ERR_RBAC_NAVIGATION',
      });
      setActiveScreen('overview');
      return;
    }
    setFocusedAppointmentId(null);
    setActiveScreen(screen);
  };

  const handleOpenAppointment = (appointmentId: string) => {
    if (!canAccessScreen(currentRole, 'appointments')) {
      captureTechnicalIssue({
        category: 'Auth',
        severity: 'Medium',
        module: 'Overview.onOpenAppointment',
        description: `Blocked unauthorized appointment access by role '${currentRole}'`,
        errorCode: 'ERR_RBAC_NAVIGATION',
      });
      return;
    }
    setFocusedAppointmentId(appointmentId);
    setActiveScreen('appointments');
  };

  const handleOpenSessionWorkspace = (sessionId?: string) => {
    if (sessionId) {
      setSelectedSessionId(sessionId);
    }
    setActiveScreen('sessions');
  };

  const handleOpenCashier = (sessionId?: string) => {
    if (!canAccessCashier(currentRole)) return;
    if (sessionId) {
      setSelectedCashierSessionId(sessionId);
    } else {
      const firstCompleted = sessions.find((s) => s.status === 'completed');
      if (firstCompleted) setSelectedCashierSessionId(firstCompleted.id);
    }
    setActiveScreen('cashier');
  };

  const handleAddClinicalNote = (
    patientId: string,
    note: ClinicalProgressNote
  ) => {
    const current = patients.find((p) => p.id === patientId);
    if (!current) return;
    const updatedPatient: Patient = {
      ...current,
      clinicalNotes: [note, ...current.clinicalNotes],
    };
    setPatients((prev) =>
      prev.map((p) => (p.id === patientId ? updatedPatient : p))
    );
    void putEntityRecord(STORES.PATIENTS, updatedPatient);
    void recordAuditAndOutbox(
      {
        actor: note.author,
        entityType: 'patient',
        entityId: patientId,
        action: 'update',
        summary: `Added ${note.noteType} to patient chart`,
      },
      [
        {
          entityType: 'patient',
          entityId: patientId,
          operationType: 'update',
          payload: { patient: updatedPatient },
        },
      ]
    );
  };

  const handleAddDocument = (patientId: string, doc: MedicalDocument) => {
    const current = patients.find((p) => p.id === patientId);
    if (!current) return;
    const updatedPatient: Patient = {
      ...current,
      documents: [doc, ...current.documents],
    };
    setPatients((prev) =>
      prev.map((p) => (p.id === patientId ? updatedPatient : p))
    );
    void putEntityRecord(STORES.PATIENTS, updatedPatient);

    const attachmentRecord: MedicalAttachmentRecord = {
      ...doc,
      patientId,
    };
    setAttachments((prev) => [attachmentRecord, ...prev]);
    void putEntityRecord(STORES.MEDICAL_ATTACHMENTS, attachmentRecord);

    void recordAuditAndOutbox(
      {
        actor: currentUser?.displayName ?? 'Clinic Staff',
        entityType: 'patient',
        entityId: patientId,
        action: 'update',
        summary: `Attached medical document "${doc.title}"`,
      },
      [
        {
          entityType: 'patient',
          entityId: patientId,
          operationType: 'update',
          payload: { patient: updatedPatient },
        },
        {
          entityType: 'medical_attachment',
          entityId: attachmentRecord.id,
          operationType: 'create',
          payload: { attachment: attachmentRecord },
        },
      ]
    );
  };

  const handleUpdateInitialAssessment = (
    patientId: string,
    assessment: string
  ) => {
    const current = patients.find((p) => p.id === patientId);
    if (!current) return;
    const updatedPatient: Patient = {
      ...current,
      initialAssessment: assessment,
    };
    setPatients((prev) =>
      prev.map((p) => (p.id === patientId ? updatedPatient : p))
    );
    void putEntityRecord(STORES.PATIENTS, updatedPatient);
    void recordAuditAndOutbox(
      {
        actor: currentUser?.displayName ?? 'Physiotherapist',
        entityType: 'patient',
        entityId: patientId,
        action: 'update',
        summary: `Updated initial physiotherapy assessment`,
      },
      [
        {
          entityType: 'patient',
          entityId: patientId,
          operationType: 'update',
          payload: { patient: updatedPatient },
        },
      ]
    );
  };

  const handleUpdatePatient = async (updated: Patient) => {
    const patientId = updated.id;
    setPatients((prev) => prev.map((p) => (p.id === patientId ? updated : p)));
    await putEntityRecord(STORES.PATIENTS, updated).catch(() => {});

    if (typeof navigator === 'undefined' || navigator.onLine) {
      try {
        const res = await fetch(`/api/patients/${encodeURIComponent(patientId)}`, {
          method: 'PUT',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'x-device-id': deviceIdRef.current,
          },
          body: JSON.stringify({
            patient: updated,
            deviceId: deviceIdRef.current,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          patient?: Patient;
          error?: string;
        };
        if (!res.ok || !data.ok || !data.patient) {
          throw new Error(data.error || 'Failed to update patient record.');
        }
        setPatients((prev) =>
          prev.map((p) => (p.id === patientId ? data.patient! : p))
        );
        await putEntityRecord(STORES.PATIENTS, data.patient);
        if (currentUser) {
          await applyServerSnapshot(currentUser.role);
        }
        return;
      } catch (err) {
        const isNetworkError =
          err instanceof TypeError ||
          (typeof navigator !== 'undefined' && !navigator.onLine);
        if (!isNetworkError) throw err;
      }
    }

    await recordAuditAndOutbox(
      {
        actor: currentUser?.displayName ?? 'Clinician',
        entityType: 'patient',
        entityId: patientId,
        action: 'update',
        summary: `Updated clinical record for ${updated.name}`,
      },
      [
        {
          entityType: 'patient',
          entityId: patientId,
          operationType: 'update',
          payload: { patient: updated },
        },
      ]
    );
  };

  const handleSavePlan = async (
    plan: TreatmentPlan,
    changeSummary: string
  ) => {
    const isExisting = plans.some((p) => p.id === plan.id);
    if (typeof navigator === 'undefined' || navigator.onLine) {
      try {
        const url = isExisting
          ? `/api/plans/${encodeURIComponent(plan.id)}`
          : '/api/plans';
        const res = await fetch(url, {
          method: isExisting ? 'PUT' : 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'x-device-id': deviceIdRef.current,
          },
          body: JSON.stringify({
            plan,
            changeSummary:
              changeSummary.trim() ||
              (isExisting ? 'Updated treatment plan' : 'Initial treatment plan created'),
            deviceId: deviceIdRef.current,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          plan?: TreatmentPlan;
          version?: TreatmentPlanVersion;
          error?: string;
        };
        if (!res.ok || !data.ok || !data.plan || !data.version) {
          throw new Error(data.error || 'Failed to save treatment plan.');
        }
        setPlans((prev) =>
          prev.some((pl) => pl.id === data.plan!.id)
            ? prev.map((pl) => (pl.id === data.plan!.id ? data.plan! : pl))
            : [data.plan!, ...prev]
        );
        setPlanVersions((prev) => [
          data.version!,
          ...prev.filter((v) => v.id !== data.version!.id),
        ]);
        await putEntityRecord(STORES.TREATMENT_PLANS, data.plan);
        await putEntityRecord(STORES.TREATMENT_PLAN_VERSIONS, data.version);
        if (currentUser) {
          await applyServerSnapshot(currentUser.role);
        }
        return;
      } catch (err) {
        const isNetworkError =
          err instanceof TypeError ||
          (typeof navigator !== 'undefined' && !navigator.onLine);
        if (!isNetworkError) throw err;
      }
    }

    const existing = plans.find((pl) => pl.id === plan.id);
    const nowIso = new Date().toISOString();
    const existingVers = planVersions.filter((v) => v.planId === plan.id);
    const prevMax = Math.max(
      existing?.currentVersion ?? 0,
      ...existingVers.map((v) => v.version),
      0
    );
    const createdVersions: TreatmentPlanVersion[] = [];
    if (existing && prevMax === 0) {
      const v1: TreatmentPlanVersion = {
        id: createEntityId('tpv'),
        planId: existing.id,
        patientId: existing.patientId,
        version: 1,
        title: existing.title,
        diagnosis: existing.diagnosis,
        packageName: existing.packageName,
        totalSessions: existing.totalSessions,
        frequency: existing.frequency ?? '',
        goals: existing.goals,
        plannedInterventions: existing.plannedInterventions ?? '',
        status: existing.status,
        changeSummary: 'Initial baseline snapshot prior to edit',
        updatedBy: 'Baseline Plan Record',
        updatedAt: nowIso,
      };
      createdVersions.push(v1);
      await putEntityRecord(STORES.TREATMENT_PLAN_VERSIONS, v1);
    }
    const nextVersionNum = existing ? (prevMax === 0 ? 2 : prevMax + 1) : 1;
    const nextPlan: TreatmentPlan = {
      ...plan,
      currentVersion: nextVersionNum,
    };
    const nextVer: TreatmentPlanVersion = {
      id: createEntityId('tpv'),
      planId: nextPlan.id,
      patientId: nextPlan.patientId,
      version: nextVersionNum,
      title: nextPlan.title,
      diagnosis: nextPlan.diagnosis,
      packageName: nextPlan.packageName,
      totalSessions: nextPlan.totalSessions,
      frequency: nextPlan.frequency ?? '',
      goals: nextPlan.goals,
      plannedInterventions: nextPlan.plannedInterventions ?? '',
      status: nextPlan.status,
      changeSummary: changeSummary.trim() || `Plan v${nextVersionNum}`,
      updatedBy: currentUser?.displayName ?? 'Physiotherapist',
      updatedAt: nowIso,
    };
    createdVersions.push(nextVer);

    setPlans((prev) =>
      prev.some((pl) => pl.id === nextPlan.id)
        ? prev.map((pl) => (pl.id === nextPlan.id ? nextPlan : pl))
        : [nextPlan, ...prev]
    );
    setPlanVersions((prev) => [...createdVersions.reverse(), ...prev]);
    await putEntityRecord(STORES.TREATMENT_PLANS, nextPlan);
    await putEntityRecord(STORES.TREATMENT_PLAN_VERSIONS, nextVer);
    await recordAuditAndOutbox(
      {
        actor: currentUser?.displayName ?? 'Physiotherapist',
        entityType: 'treatment_plan',
        entityId: nextPlan.id,
        action: existing ? 'update' : 'create',
        summary: `${existing ? 'Updated' : 'Created'} treatment plan "${nextPlan.title}" (v${nextVersionNum}): ${changeSummary}`,
      },
      [
        {
          entityType: 'treatment_plan',
          entityId: nextPlan.id,
          operationType: existing ? 'update' : 'create',
          payload: { plan: nextPlan, version: nextVer },
          idempotencyKey: `plan:${nextPlan.id}:v${nextVersionNum}`,
        },
        ...(createdVersions.length > 1
          ? [
              {
                entityType: 'treatment_plan_version' as const,
                entityId: createdVersions[createdVersions.length - 1].id,
                operationType: 'create' as const,
                payload: { version: createdVersions[createdVersions.length - 1] },
              },
            ]
          : []),
      ]
    );
  };

  const handleSaveBodyAnnotation = async (input: {
    patientId: string;
    sessionId?: string;
    annotationType?: 'initial' | 'session';
    painScore?: number;
    modelId: BodyModelId;
    viewOrientation: BodyViewOrientation;
    selectedAreas: BodyAnatomicalRegionId[];
    note: string;
  }) => {
    if (!currentUser) return;
    const record: BodyAnnotationRecord = {
      id: createEntityId('bann'),
      patientId: input.patientId,
      sessionId: input.sessionId,
      annotationType: input.annotationType ?? (input.sessionId ? 'session' : 'initial'),
      painScore: input.painScore,
      modelId: input.modelId,
      viewOrientation: input.viewOrientation,
      selectedAreas: input.selectedAreas,
      note: input.note,
      clinicianId: currentUser.id,
      clinicianName: currentUser.displayName,
      timestamp: new Date().toISOString(),
      date: TODAY_DATE,
    };
    setBodyAnnotations((prev) => [record, ...prev]);
    await putBodyAnnotation(record);
    await recordAuditAndOutbox(
      {
        actor: currentUser.displayName,
        entityType: 'body_annotation',
        entityId: record.id,
        action: 'create',
        summary: `Saved ${record.annotationType} 3D anatomical annotation (${input.selectedAreas.length} region(s))`,
      },
      [
        {
          entityType: 'body_annotation',
          entityId: record.id,
          operationType: 'create',
          payload: { annotation: record },
          idempotencyKey: `bann:${record.id}`,
        },
      ]
    );
  };

  const handleUpdateSettings = async (updates: Partial<ClinicSettings>) => {
    if (!canAccessAdminSettings(currentRole)) {
      captureTechnicalIssue({
        category: 'Auth',
        severity: 'High',
        module: 'handleUpdateSettings',
        description: `Unauthorized clinic settings update blocked for role ${currentRole}`,
        errorCode: 'ERR_FORBIDDEN_SETTINGS',
      });
      throw new Error(
        locale === 'ar'
          ? 'غير مصرح لهذا الدور بتعديل إعدادات العيادة.'
          : 'Your role is not authorized to modify clinic settings.'
      );
    }
    if (
      !canManageSuperAdminBillingSettings(currentRole) &&
      (updates.discountPolicy !== undefined ||
        updates.activeCurrency !== undefined ||
        updates.paymentPermissions !== undefined)
    ) {
      throw new Error(
        locale === 'ar'
          ? 'تعديل سياسة الخصم والعملة وصلاحيات التحصيل مقتصر على المالك (Super Admin) فقط.'
          : 'Only Super Admin (Owner) can modify discount policy, currency, or collection permissions.'
      );
    }

    const res = await fetch('/api/settings', {
      method: 'PUT',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'x-device-id': deviceIdRef.current,
      },
      body: JSON.stringify({
        ...updates,
        deviceId: deviceIdRef.current,
      }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      settings?: ClinicSettings;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.settings) {
      throw new Error(data.error || 'Failed to update clinic settings.');
    }
    setClinicSettings(data.settings);
    await putClinicSettings(data.settings);
    if (currentUser) {
      await applyServerSnapshot(currentUser.role);
    }
  };

  const handleUpdateBodyModel = async (modelId: BodyModelId) => {
    if (!canAccessAdminSettings(currentRole)) {
      captureTechnicalIssue({
        category: 'Auth',
        severity: 'High',
        module: 'handleUpdateBodyModel',
        description: `Unauthorized 3D model preset change blocked for role ${currentRole}`,
        errorCode: 'ERR_FORBIDDEN_OWNER_ONLY',
      });
      return;
    }

    await handleUpdateSettings({ selectedBodyModelId: modelId });
  };

  const handleSavePaymentMethod = async (
    method: Partial<PaymentMethodConfig> & {
      code: string;
      nameEn: string;
      nameAr: string;
      isCash: boolean;
    }
  ) => {
    if (!canManageSuperAdminBillingSettings(currentRole)) {
      captureTechnicalIssue({
        category: 'Auth',
        severity: 'High',
        module: 'handleSavePaymentMethod',
        description: `Unauthorized payment method mutation blocked for role ${currentRole}`,
        errorCode: 'ERR_FORBIDDEN_OWNER_ONLY',
      });
      throw new Error(
        locale === 'ar'
          ? 'إدارة وسائل الدفع مقتصرة على المالك (Super Admin) فقط.'
          : 'Only Super Admin (Owner) can manage payment methods.'
      );
    }

    const url = method.id
      ? `/api/payment-methods/${encodeURIComponent(method.id)}`
      : '/api/payment-methods';
    const res = await fetch(url, {
      method: method.id ? 'PUT' : 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'x-device-id': deviceIdRef.current,
      },
      body: JSON.stringify({
        method,
        deviceId: deviceIdRef.current,
      }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      method?: PaymentMethodConfig;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.method) {
      throw new Error(data.error || 'Failed to save payment method.');
    }
    const saved = data.method;
    setPaymentMethods((prev) => {
      const exists = prev.some((m) => m.id === saved.id);
      const next = exists
        ? prev.map((m) => (m.id === saved.id ? saved : m))
        : [...prev, saved];
      return next.sort((a, b) => a.sortOrder - b.sortOrder);
    });
    await putEntityRecord(STORES.PAYMENT_METHODS, saved);
  };

  const handleTogglePaymentMethod = async (id: string, isActive: boolean) => {
    if (!canManageSuperAdminBillingSettings(currentRole)) {
      throw new Error(
        locale === 'ar'
          ? 'تفعيل/تعطيل وسائل الدفع مقتصر على المالك فقط.'
          : 'Only Super Admin (Owner) can toggle payment methods.'
      );
    }
    const res = await fetch(
      `/api/payment-methods/${encodeURIComponent(id)}/toggle`,
      {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'x-device-id': deviceIdRef.current,
        },
        body: JSON.stringify({
          isActive,
          deviceId: deviceIdRef.current,
        }),
      }
    );
    const data = (await res.json()) as {
      ok?: boolean;
      method?: PaymentMethodConfig;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.method) {
      throw new Error(data.error || 'Failed to toggle payment method.');
    }
    setPaymentMethods((prev) =>
      prev.map((m) => (m.id === id ? data.method! : m))
    );
    await putEntityRecord(STORES.PAYMENT_METHODS, data.method);
  };

  const handleDeletePaymentMethod = async (id: string) => {
    if (!canManageSuperAdminBillingSettings(currentRole)) {
      throw new Error(
        locale === 'ar'
          ? 'حذف وسائل الدفع مقتصر على المالك فقط.'
          : 'Only Super Admin (Owner) can delete payment methods.'
      );
    }
    const res = await fetch(`/api/payment-methods/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: {
        'x-device-id': deviceIdRef.current,
      },
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      throw new Error(data.error || 'Failed to delete payment method.');
    }
    setPaymentMethods((prev) => prev.filter((m) => m.id !== id));
    await deleteEntityRecord(STORES.PAYMENT_METHODS, id);
  };

  const handleUpdateTechnicalIssue = async (
    issueId: string,
    updates: {
      status: TechnicalIssueStatus;
      assignee: string;
      resolutionNotes: string;
    }
  ) => {
    if (!canAccessTechnicalMonitoring(currentRole)) return;
    const res = await fetch(`/api/monitoring/issues/${encodeURIComponent(issueId)}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'x-device-id': deviceIdRef.current,
      },
      body: JSON.stringify({
        ...updates,
        deviceId: deviceIdRef.current,
      }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      issue?: TechnicalIssue;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.issue) {
      throw new Error(data.error || 'Failed to update issue status.');
    }
    setTechnicalIssues((prev) =>
      prev.map((iss) => (iss.id === issueId ? data.issue! : iss))
    );
    await putTechnicalIssue(data.issue);
  };

  const refreshStaffUsers = useCallback(async () => {
    if (!canViewStaffDirectory) {
      setStaffUsers([]);
      return;
    }
    const res = await fetch('/api/users', { credentials: 'include' });
    const data = (await res.json()) as { ok?: boolean; users?: StaffUser[] };
    if (res.ok && data.ok && Array.isArray(data.users)) {
      setStaffUsers(data.users);
    }
  }, [canViewStaffDirectory]);

  useEffect(() => {
    void refreshStaffUsers();
  }, [refreshStaffUsers]);

  const handleCreateStaffUser = async (payload: {
    username: string;
    displayName: string;
    password: string;
    role: UserRole;
    employeeId?: string;
    therapistId?: string;
    title?: string;
  }) => {
    if (!currentUser || !canManageUsers(currentRole)) {
      throw new Error(
        locale === 'ar'
          ? 'هذه العملية متاحة للمالك فقط.'
          : 'Only the Owner can manage staff accounts.'
      );
    }
    const res = await fetch('/api/users', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'x-device-id': deviceIdRef.current,
      },
      body: JSON.stringify({ ...payload, deviceId: deviceIdRef.current }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      user?: StaffUser;
      errorCode?: string;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.user) {
      throw new Error(data.errorCode || data.error || 'Failed to create user.');
    }
    await refreshStaffUsers();
    await applyServerSnapshot(currentRole);
  };

  const handleChangeStaffRole = async (userId: string, role: UserRole) => {
    if (!currentUser || !canManageUsers(currentRole)) {
      throw new Error(
        locale === 'ar'
          ? 'هذه العملية متاحة للمالك فقط.'
          : 'Only the Owner can manage staff accounts.'
      );
    }
    const res = await fetch(`/api/users/${encodeURIComponent(userId)}/role`, {
      method: 'PUT',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'x-device-id': deviceIdRef.current,
      },
      body: JSON.stringify({ role, deviceId: deviceIdRef.current }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      user?: StaffUser;
      errorCode?: string;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.user) {
      throw new Error(data.errorCode || data.error || 'Failed to update role.');
    }
    await refreshStaffUsers();
    await applyServerSnapshot(currentRole);
  };

  const handleUpdateStaffPermissions = async (
    userId: string,
    permissions: PermissionOverrides
  ) => {
    if (!canManagePermissions) {
      throw new Error('ERR_PERMISSION_DENIED');
    }
    const res = await fetch(`/api/users/${encodeURIComponent(userId)}/permissions`, {
      method: 'PUT',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'x-device-id': deviceIdRef.current,
      },
      body: JSON.stringify({ permissions, deviceId: deviceIdRef.current }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      user?: StaffUser;
      errorCode?: string;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.user) {
      throw new Error(data.errorCode || data.error || 'ERR_PERMISSION_DENIED');
    }
    await refreshStaffUsers();
    await applyServerSnapshot(currentRole);
  };

  const handleResetStaffPassword = async (userId: string, password: string) => {
    if (!canCreateUsers) throw new Error('ERR_FORBIDDEN_ROLE');
    const res = await fetch(
      `/api/users/${encodeURIComponent(userId)}/reset-password`,
      {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'x-device-id': deviceIdRef.current,
        },
        body: JSON.stringify({ password, deviceId: deviceIdRef.current }),
      }
    );
    const data = (await res.json()) as {
      ok?: boolean;
      user?: StaffUser;
      errorCode?: string;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.user) {
      throw new Error(data.errorCode || data.error || 'ERR_WEAK_PASSWORD');
    }
    await refreshStaffUsers();
    await applyServerSnapshot(currentRole);
  };

  const handleOpenCustodyDrawer = async (
    openingBalance: number,
    currency?: CurrencyCode
  ) => {
    if (!currentUser || !canAccessCashier(currentRole)) return;
    const employeeId = resolveEmployeeId(currentUser.employeeId);
    const targetCurrency: CurrencyCode =
      currency ?? clinicSettings.activeCurrency ?? 'EGP';

    if (typeof navigator === 'undefined' || navigator.onLine) {
      const res = await fetch('/api/custody/open', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'x-device-id': deviceIdRef.current,
        },
        body: JSON.stringify({
          openingBalance,
          currency: targetCurrency,
          deviceId: deviceIdRef.current,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        account?: CashCustodyAccount;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.account) {
        throw new Error(data.error || 'Unable to open shift cash drawer.');
      }
      await putEntityRecord(STORES.CASH_CUSTODY_ACCOUNTS, data.account);
      setCustodyAccounts((prev) => {
        const filtered = prev.filter((a) => a.id !== data.account!.id);
        return [data.account!, ...filtered];
      });
      await applyServerSnapshot(currentUser.role);
      return;
    }

    const existing = findActiveOpenCustodyAccount(
      custodyAccounts,
      employeeId,
      targetCurrency
    );
    if (existing) return;
    const created: CashCustodyAccount = {
      id: createEntityId('cust'),
      employeeId,
      employeeName: currentUser.displayName,
      role: currentUser.title,
      currency: targetCurrency,
      date: TODAY_DATE,
      openingBalance: fromCents(toCents(openingBalance)),
      cashCollections: 0,
      cashRefunds: 0,
      cashReceivedFromHandover: 0,
      cashHandedOver: 0,
      actualCountedCash: null,
      status: 'Open',
    };
    await putEntityRecord(STORES.CASH_CUSTODY_ACCOUNTS, created);
    setCustodyAccounts((prev) => [created, ...prev]);
    // Queue the open for server replay. A local-only drawer is dropped by the
    // next role-filtered snapshot and would leave offline cash collections
    // with no authoritative custody account.
    await recordAuditAndOutbox(
      {
        actor: currentUser.displayName,
        entityType: 'cash_custody',
        entityId: created.id,
        action: 'create',
        summary: `Opened offline ${targetCurrency} shift cash drawer (${openingBalance.toFixed(2)} ${targetCurrency} float)`,
      },
      [
        {
          entityType: 'cash_custody',
          entityId: created.id,
          operationType: 'create',
          payload: { account: created },
          idempotencyKey: `cust-open:${created.id}`,
        },
      ]
    );
  };

  const handleCreateInvoice = async (invoice: Invoice) => {
    if (!canCreateInvoices(currentRole) || !canCollect) {
      return;
    }
    if (
      invoice.sessionId &&
      invoices.some((inv) => inv.sessionId === invoice.sessionId)
    ) {
      return;
    }
    setInvoices((prev) => [invoice, ...prev]);
    await putEntityRecord(STORES.INVOICES, invoice);
    await recordAuditAndOutbox(
      {
        actor: currentUser?.displayName ?? 'Reception Billing',
        entityType: 'invoice',
        entityId: invoice.id,
        action: 'create',
        summary: `Created invoice ${invoice.invoiceNumber} (${
          invoice.currency ?? 'EGP'
        } ${invoice.totalAmount.toFixed(2)})`,
      },
      [
        {
          entityType: 'invoice',
          entityId: invoice.id,
          operationType: 'create',
          payload: { invoice },
          idempotencyKey: `inv:${invoice.id}`,
        },
      ]
    );
  };

  /**
   * Therapist clinical closeout hand-off. Creates ONLY a collection request.
   * No invoice, payment, refund or revenue record is created or modified.
   * Runs through the existing outbox so it stays safe while offline.
   */
  const handleSubmitCollectionRequest = async (payload: {
    sessionId: string;
    amountDue: number;
    note: string;
  }): Promise<CollectionRequest | null> => {
    if (currentRole !== 'therapist' || !currentUser?.therapistId) {
      captureTechnicalIssue({
        category: 'Auth',
        severity: 'High',
        module: 'handleSubmitCollectionRequest',
        description: `Only an assigned therapist may submit a collection request (role ${currentRole})`,
        errorCode: 'ERR_FORBIDDEN_ROLE',
      });
      throw new Error(
        locale === 'ar'
          ? 'فقط الأخصائي المعالج يمكنه إرسال طلب تحصيل.'
          : 'Only the assigned therapist may submit a collection request.'
      );
    }

    const session = sessions.find((item) => item.id === payload.sessionId);
    if (
      !session ||
      session.status !== 'completed' ||
      session.therapistId !== currentUser.therapistId
    ) {
      throw new Error(
        locale === 'ar'
          ? 'الجلسة غير مكتملة أو غير مسندة إليك.'
          : 'Session is not completed or is not assigned to you.'
      );
    }
    if (
      collectionRequests.some(
        (request) => request.sessionId === session.id && request.status === 'pending'
      )
    ) {
      throw new Error(
        locale === 'ar'
          ? 'يوجد طلب تحصيل قيد الانتظار لهذه الجلسة بالفعل.'
          : 'A collection request is already pending for this session.'
      );
    }

    const amountDue = Math.round((Number(payload.amountDue) + Number.EPSILON) * 100) / 100;
    if (!Number.isFinite(amountDue) || amountDue <= 0) {
      throw new Error(
        locale === 'ar' ? 'مبلغ التحصيل غير صالح.' : 'Invalid collection amount.'
      );
    }
    const note = payload.note.trim();
    if (note.length < 3 || note.length > 500) {
      throw new Error(
        locale === 'ar'
          ? 'الملاحظة يجب أن تكون بين 3 و500 حرف.'
          : 'Note must be between 3 and 500 characters.'
      );
    }

    const request: CollectionRequest = {
      id: `cr-${crypto.randomUUID()}`,
      sessionId: session.id,
      patientId: session.patientId,
      therapistId: session.therapistId,
      amountDue,
      note,
      status: 'pending',
      requestedByName: currentUser.displayName,
      requestedAt: new Date().toISOString(),
      deviceId: deviceIdRef.current,
    };

    const outcomes = await recordAuditAndOutbox(
      {
        actor: currentUser.displayName,
        entityType: 'collection_request',
        entityId: request.id,
        action: 'create',
        summary: `Therapist submitted collection request ${amountDue.toFixed(2)} for session ${session.id.slice(0, 12)}`,
        result: 'Success',
      },
      [
        {
          entityType: 'collection_request',
          entityId: request.id,
          operationType: 'create',
          payload: { request },
          idempotencyKey: `cr:${request.id}`,
        },
      ]
    );
    const rejected = outcomes.find((outcome) => outcome.status === 'rejected');
    if (rejected) {
      throw new Error(
        ('error' in rejected ? rejected.error : null) ||
          (locale === 'ar' ? 'تم رفض طلب التحصيل.' : 'Collection request was rejected.')
      );
    }

    setCollectionRequests((prev) => [request, ...prev]);
    await putEntityRecord(STORES.COLLECTION_REQUESTS, request).catch(() => {});
    return request;
  };

  const handleCancelCollectionRequest = async (requestId: string): Promise<void> => {
    if (!canCollect || !currentUser) return;
    const res = await fetch(
      `/api/collection-requests/${encodeURIComponent(requestId)}/cancel`,
      {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'x-device-id': deviceIdRef.current,
        },
        body: JSON.stringify({ deviceId: deviceIdRef.current }),
      }
    );
    const data = (await res.json()) as {
      ok?: boolean;
      request?: CollectionRequest;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.request) {
      throw new Error(
        data.error ||
          (locale === 'ar' ? 'تعذر إلغاء طلب التحصيل.' : 'Could not cancel the collection request.')
      );
    }
    setCollectionRequests((prev) =>
      prev.map((item) => (item.id === requestId ? data.request! : item))
    );
    await putEntityRecord(STORES.COLLECTION_REQUESTS, data.request).catch(() => {});
  };

  const handleApplyDiscount = async (payload: {
    invoiceId: string;
    discountType: 'fixed' | 'percent';
    discountValue: number;
    reason: string;
  }): Promise<Invoice | null> => {
    const policy = clinicSettings.discountPolicy;
    const allowed =
      canCollect &&
      (policy?.allowCashierDiscount !== false || currentRole === 'owner');
    if (!allowed || !currentUser) {
      captureTechnicalIssue({
        category: 'Auth',
        severity: 'High',
        module: 'handleApplyDiscount',
        description: `Unauthorized discount blocked for role ${currentRole}`,
        errorCode: 'ERR_FORBIDDEN_DISCOUNT',
      });
      throw new Error(
        locale === 'ar'
          ? 'غير مصرح لهذا الدور بتطبيق خصم على الفاتورة.'
          : 'Your role is not authorized to apply invoice discounts.'
      );
    }

    const targetInvoice = invoices.find((inv) => inv.id === payload.invoiceId);
    if (!targetInvoice || targetInvoice.status === 'Refunded') {
      throw new Error(
        locale === 'ar'
          ? 'الفاتورة غير صالحة أو مستردة.'
          : 'Selected invoice is unavailable or refunded.'
      );
    }

    if (policy?.requireReason && !payload.reason.trim()) {
      throw new Error(
        locale === 'ar' ? 'سبب الخصم إلزامي.' : 'Discount reason is required.'
      );
    }
    if (currentRole !== 'owner' && policy) {
      if (
        payload.discountType === 'percent' &&
        payload.discountValue > policy.maxPercentDiscount
      ) {
        throw new Error(
          locale === 'ar'
            ? `الخصم يتجاوز الحد الأقصى (${policy.maxPercentDiscount}%).`
            : `Discount exceeds clinic policy limit (${policy.maxPercentDiscount}%).`
        );
      }
      if (
        payload.discountType === 'fixed' &&
        payload.discountValue > policy.maxFixedDiscountEgp
      ) {
        throw new Error(
          locale === 'ar'
            ? `الخصم يتجاوز الحد الأقصى (${policy.maxFixedDiscountEgp} ج.م).`
            : `Discount exceeds clinic policy limit (${policy.maxFixedDiscountEgp} EGP).`
        );
      }
    }

    const subtotal =
      targetInvoice.subtotalAmount ??
      addCurrency(targetInvoice.totalAmount, targetInvoice.discountAmount ?? 0);
    const localEval = computeInvoiceDiscount({
      subtotal,
      discountType: payload.discountType,
      discountValue: payload.discountValue,
    });
    if (toCents(localEval.finalTotal) < toCents(targetInvoice.paidAmount)) {
      throw new Error(
        locale === 'ar'
          ? 'لا يمكن أن يقل الصافي عن المبلغ المدفوع مسبقاً.'
          : 'Discount cannot reduce final total below already paid amount.'
      );
    }

    if (typeof navigator === 'undefined' || navigator.onLine) {
      try {
        const res = await fetch(
          `/api/invoices/${encodeURIComponent(payload.invoiceId)}/discount`,
          {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              'x-device-id': deviceIdRef.current,
            },
            body: JSON.stringify({
              deviceId: deviceIdRef.current,
              discountType: payload.discountType,
              discountValue: payload.discountValue,
              reason: payload.reason,
            }),
          }
        );
        const data = (await res.json()) as {
          ok?: boolean;
          invoice?: Invoice;
          error?: string;
          errorCode?: string;
        };
        if (!res.ok || !data.ok || !data.invoice) {
          throw new Error(data.error || data.errorCode || 'Discount rejected by server.');
        }
        await putEntityRecord(STORES.INVOICES, data.invoice);
        setInvoices((prev) =>
          prev.map((inv) => (inv.id === data.invoice!.id ? data.invoice! : inv))
        );
        await applyServerSnapshot(currentUser.role);
        return data.invoice;
      } catch (err) {
        const isNetworkError =
          err instanceof TypeError ||
          (typeof navigator !== 'undefined' && !navigator.onLine);
        if (!isNetworkError) throw err;
      }
    }

    const nextPaidCents = toCents(targetInvoice.paidAmount);
    const finalCents = toCents(localEval.finalTotal);
    const nextStatus: Invoice['status'] =
      nextPaidCents >= finalCents && finalCents > 0
        ? 'Paid'
        : nextPaidCents > 0
          ? 'Partial'
          : 'Unpaid';
    const updatedInv: Invoice = {
      ...targetInvoice,
      subtotalAmount: subtotal,
      discountType: localEval.discountAmount > 0 ? payload.discountType : undefined,
      discountValue: localEval.discountAmount > 0 ? payload.discountValue : 0,
      discountAmount: localEval.discountAmount,
      discountReason: payload.reason.trim(),
      discountAppliedBy: currentUser.displayName,
      discountAppliedAt: new Date().toISOString(),
      totalAmount: localEval.finalTotal,
      status: nextStatus,
    };
    await putEntityRecord(STORES.INVOICES, updatedInv);
    setInvoices((prev) =>
      prev.map((inv) => (inv.id === updatedInv.id ? updatedInv : inv))
    );
    await recordAuditAndOutbox(
      {
        actor: currentUser.displayName,
        entityType: 'invoice',
        entityId: updatedInv.id,
        action: 'discount',
        summary: `Applied offline discount (${localEval.discountAmount}) to ${updatedInv.invoiceNumber}`,
      },
      [
        {
          entityType: 'invoice',
          entityId: updatedInv.id,
          operationType: 'update',
          payload: { invoice: updatedInv },
        },
      ]
    );
    return updatedInv;
  };

  const resolveReplayedPayment = (idemKey: string): PaymentTransaction | null => {
    if (!processedFinancialKeysRef.current.has(idemKey)) return null;
    const replayed =
      processedPaymentResultsRef.current.get(idemKey) ??
      transactions.find((tx) => tx.idempotencyKey === idemKey) ??
      null;
    if (replayed) {
      processedPaymentResultsRef.current.set(idemKey, replayed);
      setReceiptModalTx(replayed);
    }
    return replayed;
  };

  const pendingRequestsForInvoice = (invoice: Invoice) =>
    invoice.sessionId
      ? collectionRequests.filter(
          (request) =>
            request.sessionId === invoice.sessionId &&
            request.status === 'pending'
        )
      : [];

  const applyLocalCollectionFulfilment = (fulfilled: CollectionRequest[]) => {
    if (fulfilled.length === 0) return;
    setCollectionRequests((prev) =>
      prev.map((item) => fulfilled.find((f) => f.id === item.id) ?? item)
    );
    for (const request of fulfilled) {
      void putEntityRecord(STORES.COLLECTION_REQUESTS, request).catch(() => {});
    }
  };

  const buildCollectionFulfilOperations = (
    invoice: Invoice,
    transaction: PaymentTransaction
  ) => {
    const resolvedAt = new Date().toISOString();
    return pendingRequestsForInvoice(invoice).map((request) => {
      const fulfilled: CollectionRequest = {
        ...request,
        status: 'fulfilled',
        linkedPaymentId: transaction.id,
        resolvedByName: currentUser?.displayName ?? 'Cashier',
        resolvedAt,
      };
      return {
        request: fulfilled,
        operation: createPendingOperation({
          entityType: 'collection_request',
          entityId: request.id,
          operationType: 'status_change',
          payload: { request: fulfilled, paymentTransactionId: transaction.id },
          idempotencyKey: `cr-fulfil:${request.id}:${transaction.id}`,
          deviceId: deviceIdRef.current,
        }),
      };
    });
  };

  const fulfilRequestsOnline = async (
    invoice: Invoice,
    transaction: PaymentTransaction
  ) => {
    for (const request of pendingRequestsForInvoice(invoice)) {
      try {
        const res = await fetch(
          `/api/collection-requests/${encodeURIComponent(request.id)}/fulfil`,
          {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              'x-device-id': deviceIdRef.current,
            },
            body: JSON.stringify({
              deviceId: deviceIdRef.current,
              paymentTransactionId: transaction.id,
            }),
          }
        );
        const data = (await res.json()) as {
          ok?: boolean;
          request?: CollectionRequest;
        };
        if (res.ok && data.ok && data.request) {
          applyLocalCollectionFulfilment([data.request]);
        }
      } catch {
        // The next role-filtered snapshot still carries the authoritative status.
      }
    }
  };

  const handleRecordSplitPayment = async (payload: {
    invoiceId: string;
    patientId: string;
    allocations: PaymentAllocation[];
    notes: string;
    idempotencyKey?: string;
  }): Promise<PaymentTransaction | null> => {
    if (!canCollect || !currentUser) {
      captureTechnicalIssue({
        category: 'Auth',
        severity: 'High',
        module: 'handleRecordSplitPayment',
        description: `Unauthorized split payment attempt blocked for role ${currentRole}`,
        errorCode: 'ERR_FORBIDDEN_PAYMENT',
      });
      throw new Error(
        locale === 'ar'
          ? 'غير مصرح لهذا الدور بتحصيل المدفوعات.'
          : 'Your role is not authorized to collect payments.'
      );
    }

    const targetInvoice = invoices.find((inv) => inv.id === payload.invoiceId);
    if (!targetInvoice || targetInvoice.status === 'Refunded') {
      throw new Error(
        locale === 'ar'
          ? 'الفاتورة غير صالحة أو مستردة بالكامل.'
          : 'Selected invoice is unavailable or refunded.'
      );
    }

    const invoiceCurrency: CurrencyCode = resolveInvoiceCurrency(targetInvoice);
    const remainingCents =
      toCents(targetInvoice.totalAmount) - toCents(targetInvoice.paidAmount);
    const totalAllocCents = payload.allocations.reduce(
      (s, row) => s + toCents(row.amount),
      0
    );
    if (totalAllocCents <= 0 || totalAllocCents > remainingCents) {
      throw new Error(
        locale === 'ar'
          ? 'مجموع الدفعات غير صالح أو يتجاوز الرصيد المتبقي على الفاتورة.'
          : 'Split payment total exceeds remaining invoice balance.'
      );
    }

    const idemKey =
      payload.idempotencyKey ?? createEntityId(`idem-split-${payload.invoiceId}`);
    const replayed = resolveReplayedPayment(idemKey);
    if (replayed) return replayed;

    const shouldTryServer = typeof navigator === 'undefined' || navigator.onLine;
    if (shouldTryServer) {
      try {
        const res = await fetch('/api/payments/split', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'x-device-id': deviceIdRef.current,
          },
          body: JSON.stringify({
            deviceId: deviceIdRef.current,
            invoiceId: payload.invoiceId,
            patientId: payload.patientId,
            allocations: payload.allocations,
            notes: payload.notes,
            idempotencyKey: idemKey,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          transaction?: PaymentTransaction;
          invoice?: Invoice;
          updatedCustody?: CashCustodyAccount | null;
          errorCode?: string;
          error?: string;
        };
        if (!res.ok || !data.ok || !data.transaction || !data.invoice) {
          const errCode = data.errorCode || 'ERR_PAYMENT_REJECTED';
          throw new Error(
            getPaymentErrorMessage(errCode, { locale, currency: invoiceCurrency })
          );
        }

        processedFinancialKeysRef.current.add(idemKey);
        processedPaymentResultsRef.current.set(idemKey, data.transaction);
        await atomicFinancialCommit({
          payments: [data.transaction],
          invoices: [data.invoice],
          custodyAccounts: data.updatedCustody ? [data.updatedCustody] : undefined,
        });

        setTransactions((prev) => {
          const exists = prev.some((t) => t.id === data.transaction!.id);
          return exists ? prev : [data.transaction!, ...prev];
        });
        setInvoices((prev) =>
          prev.map((inv) => (inv.id === data.invoice!.id ? data.invoice! : inv))
        );
        if (data.updatedCustody) {
          setCustodyAccounts((prev) =>
            prev.map((acc) =>
              acc.id === data.updatedCustody!.id ? data.updatedCustody! : acc
            )
          );
        }

        // Close the collection-request loop: a therapist's hand-off note for
        // this session becomes fulfilled only once a real payment exists.
        await fulfilRequestsOnline(data.invoice, data.transaction);
        setReceiptModalTx(data.transaction);
        await applyServerSnapshot(currentUser.role);
        return data.transaction;
      } catch (err) {
        const isNetworkError =
          err instanceof TypeError ||
          (typeof navigator !== 'undefined' && !navigator.onLine);
        if (!isNetworkError) {
          captureTechnicalIssue({
            category: 'Financial',
            severity: 'High',
            module: 'handleRecordSplitPayment',
            description:
              err instanceof Error ? err.message : 'Split payment rejected by server.',
            errorCode: 'ERR_SPLIT_PAYMENT_SERVER',
          });
          throw err;
        }
      }
    }

    // Offline atomic split payment commit path
    const methodsMap = Object.fromEntries(paymentMethods.map((m) => [m.code, m]));
    const resolvedAllocations: PaymentAllocation[] = payload.allocations.map((row) => {
      const cfg = methodsMap[row.methodCode];
      if (cfg && !cfg.isActive) {
        throw new Error('Selected payment method is inactive.');
      }
      return {
        methodCode: cfg?.code ?? row.methodCode,
        methodNameEn: cfg?.nameEn ?? row.methodNameEn,
        methodNameAr: cfg?.nameAr ?? row.methodNameAr,
        isCash: cfg ? cfg.isCash : Boolean(row.isCash),
        amount: fromCents(toCents(row.amount)),
        reference: row.reference,
      };
    });

    const cashDelta = computeCustodyDeltaFromAllocations(resolvedAllocations);
    const collectorEmployeeId = resolveEmployeeId(currentUser.employeeId);
    let updatedCustody: CashCustodyAccount | undefined;
    if (toCents(cashDelta) > 0) {
      const openDrawer = findActiveOpenCustodyAccount(
        custodyAccounts,
        collectorEmployeeId,
        invoiceCurrency
      );
      if (!openDrawer) {
        throw new Error(
          locale === 'ar'
            ? `لا يوجد درج عهدة نقدية مفتوح بعملة ${invoiceCurrency} لهذا الموظف.`
            : `Open a Cash Custody drawer in ${invoiceCurrency} for your account before collecting Cash.`
        );
      }
      updatedCustody = {
        ...openDrawer,
        cashCollections: addCurrency(openDrawer.cashCollections, cashDelta),
      };
    }

    const totalAmount = fromCents(totalAllocCents);
    const methodEn = resolvedAllocations.map((a) => a.methodNameEn).join(' + ');
    const receiptNum = generateReceiptNumber('Payment', TODAY_DATE);
    const newTx: PaymentTransaction = {
      id: createEntityId('tx'),
      receiptNumber: receiptNum,
      invoiceId: payload.invoiceId,
      patientId: payload.patientId,
      currency: invoiceCurrency,
      amount: totalAmount,
      method: resolvedAllocations.length > 1 ? 'Split' : methodEn,
      allocations: resolvedAllocations,
      type: 'Payment',
      date: TODAY_DATE,
      timestamp: new Date().toTimeString().slice(0, 5),
      collectedByEmployeeId: collectorEmployeeId,
      authorizedByEmployeeId: currentUser.id,
      authorizedByName: currentUser.displayName,
      notes: payload.notes,
      idempotencyKey: idemKey,
      reprintCount: 0,
    };

    const nextInvoice = computeUpdatedInvoiceTotals(
      targetInvoice,
      totalAmount,
      'Payment'
    );
    const auditEntry = createAuditLogEntry({
      actor: currentUser.displayName,
      actorRole: currentUser.role,
      deviceId: deviceIdRef.current,
      entityType: 'payment',
      entityId: newTx.id,
      action: 'payment',
      summary: `Offline split payment [${methodEn}] ${invoiceCurrency} ${totalAmount.toFixed(2)} (${receiptNum})`,
      result: 'Success',
    });
    const pendingOp = createPendingOperation({
      entityType: 'payment',
      entityId: newTx.id,
      operationType: 'create',
      payload: { transaction: newTx },
      idempotencyKey: idemKey,
      deviceId: deviceIdRef.current,
    });
    const collectionFulfilments = buildCollectionFulfilOperations(
      targetInvoice,
      newTx
    );
    const fulfilOps = collectionFulfilments.map(
      (fulfilment) => fulfilment.operation
    );

    await atomicFinancialCommit({
      payments: [newTx],
      invoices: [nextInvoice],
      custodyAccounts: updatedCustody ? [updatedCustody] : undefined,
      auditLogs: [auditEntry],
      pendingOperations: [pendingOp, ...fulfilOps],
    });

    applyLocalCollectionFulfilment(
      collectionFulfilments.map((fulfilment) => fulfilment.request)
    );
    processedFinancialKeysRef.current.add(idemKey);
    processedPaymentResultsRef.current.set(idemKey, newTx);
    setTransactions((prev) => [newTx, ...prev]);
    setInvoices((prev) =>
      prev.map((inv) => (inv.id === nextInvoice.id ? nextInvoice : inv))
    );
    if (updatedCustody) {
      setCustodyAccounts((prev) =>
        prev.map((acc) =>
          acc.id === updatedCustody!.id ? updatedCustody! : acc
        )
      );
    }
    setAuditLogs((prev) => [auditEntry, ...prev]);
    const nextOps = [pendingOp, ...fulfilOps, ...pendingOpsRef.current];
    pendingOpsRef.current = nextOps;
    setPendingOperations(nextOps);

    setReceiptModalTx(newTx);
    return newTx;
  };

  const handleRecordPayment = async (payload: {
    invoiceId: string;
    patientId: string;
    amount: number;
    method: PaymentMethod;
    notes: string;
    idempotencyKey?: string;
  }): Promise<PaymentTransaction | null> => {
    if (!canCollect || !currentUser) {
      captureTechnicalIssue({
        category: 'Auth',
        severity: 'High',
        module: 'handleRecordPayment',
        description: `Unauthorized payment attempt blocked for role ${currentRole}`,
        errorCode: 'ERR_FORBIDDEN_PAYMENT',
      });
      throw new Error(
        locale === 'ar'
          ? 'غير مصرح لهذا الدور بتحصيل المدفوعات.'
          : 'Your role is not authorized to collect payments.'
      );
    }

    const targetInvoice = invoices.find((inv) => inv.id === payload.invoiceId);
    if (!targetInvoice || targetInvoice.status === 'Refunded') {
      throw new Error(
        locale === 'ar'
          ? 'الفاتورة غير صالحة أو مستردة بالكامل.'
          : 'Selected invoice is unavailable or refunded.'
      );
    }

    const invoiceCurrency: CurrencyCode = resolveInvoiceCurrency(targetInvoice);
    const amountCents = toCents(payload.amount);
    const remainingCents =
      toCents(targetInvoice.totalAmount) - toCents(targetInvoice.paidAmount);
    if (amountCents <= 0 || amountCents > remainingCents) {
      throw new Error(
        locale === 'ar'
          ? 'المبلغ المدخل يتجاوز الرصيد المتبقي على الفاتورة.'
          : 'Payment amount exceeds remaining invoice balance.'
      );
    }

    const idemKey =
      payload.idempotencyKey ?? createEntityId(`idem-pay-${payload.invoiceId}`);
    const replayed = resolveReplayedPayment(idemKey);
    if (replayed) return replayed;

    const shouldTryServer = typeof navigator === 'undefined' || navigator.onLine;
    if (shouldTryServer) {
      try {
        const res = await fetch('/api/payments', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'x-device-id': deviceIdRef.current,
          },
          body: JSON.stringify({
            deviceId: deviceIdRef.current,
            invoiceId: payload.invoiceId,
            patientId: payload.patientId,
            amount: fromCents(amountCents),
            method: payload.method,
            notes: payload.notes,
            idempotencyKey: idemKey,
          }),
        });

        const data = (await res.json()) as {
          ok?: boolean;
          transaction?: PaymentTransaction;
          invoice?: Invoice;
          updatedCustody?: CashCustodyAccount | null;
          errorCode?: string;
          error?: string;
        };

        if (!res.ok || !data.ok || !data.transaction || !data.invoice) {
          const errCode = data.errorCode || 'ERR_PAYMENT_REJECTED';
          throw new Error(
            getPaymentErrorMessage(errCode, { locale, currency: invoiceCurrency })
          );
        }

        processedFinancialKeysRef.current.add(idemKey);
        processedPaymentResultsRef.current.set(idemKey, data.transaction);
        await atomicFinancialCommit({
          payments: [data.transaction],
          invoices: [data.invoice],
          custodyAccounts: data.updatedCustody ? [data.updatedCustody] : undefined,
        });

        setTransactions((prev) => {
          const exists = prev.some((t) => t.id === data.transaction!.id);
          return exists ? prev : [data.transaction!, ...prev];
        });
        setInvoices((prev) =>
          prev.map((inv) => (inv.id === data.invoice!.id ? data.invoice! : inv))
        );
        if (data.updatedCustody) {
          setCustodyAccounts((prev) =>
            prev.map((acc) =>
              acc.id === data.updatedCustody!.id ? data.updatedCustody! : acc
            )
          );
        }

        // Close the collection-request loop: a therapist's hand-off note for
        // this session becomes fulfilled only once a real payment exists.
        await fulfilRequestsOnline(data.invoice, data.transaction);
        setReceiptModalTx(data.transaction);
        await applyServerSnapshot(currentUser.role);
        return data.transaction;
      } catch (err) {
        const isNetworkError =
          err instanceof TypeError ||
          (typeof navigator !== 'undefined' && !navigator.onLine);
        if (!isNetworkError) {
          captureTechnicalIssue({
            category: 'Financial',
            severity: 'High',
            module: 'handleRecordPayment',
            description:
              err instanceof Error ? err.message : 'Payment rejected by server.',
            errorCode: 'ERR_PAYMENT_SERVER',
          });
          throw err;
        }
      }
    }

    // Offline atomic IDB commit path
    const collectorEmployeeId = resolveEmployeeId(currentUser.employeeId);
    let updatedCustody: CashCustodyAccount | undefined;
    if (payload.method === 'Cash') {
      const openDrawer = findActiveOpenCustodyAccount(
        custodyAccounts,
        collectorEmployeeId,
        invoiceCurrency
      );
      if (!openDrawer) {
        throw new Error(
          locale === 'ar'
            ? `لا يوجد درج عهدة نقدية مفتوح بعملة ${invoiceCurrency} لهذا الموظف.`
            : `Open a Cash Custody drawer in ${invoiceCurrency} for your account before collecting Cash.`
        );
      }
      updatedCustody = {
        ...openDrawer,
        cashCollections: addCurrency(
          openDrawer.cashCollections,
          fromCents(amountCents)
        ),
      };
    }

    const receiptNum = generateReceiptNumber('Payment', TODAY_DATE);
    const nowTime = new Date().toTimeString().slice(0, 5);
    const newTx: PaymentTransaction = {
      id: createEntityId('tx'),
      receiptNumber: receiptNum,
      invoiceId: payload.invoiceId,
      patientId: payload.patientId,
      currency: invoiceCurrency,
      amount: fromCents(amountCents),
      method: payload.method,
      type: 'Payment',
      date: TODAY_DATE,
      timestamp: nowTime,
      collectedByEmployeeId: collectorEmployeeId,
      authorizedByEmployeeId: currentUser.id,
      authorizedByName: currentUser.displayName,
      notes: payload.notes,
      idempotencyKey: idemKey,
      reprintCount: 0,
    };

    const nextInvoice = computeUpdatedInvoiceTotals(
      targetInvoice,
      newTx.amount,
      'Payment'
    );
    const auditEntry = createAuditLogEntry({
      actor: currentUser.displayName,
      actorRole: currentUser.role,
      deviceId: deviceIdRef.current,
      entityType: 'payment',
      entityId: newTx.id,
      action: 'payment',
      summary: `Offline ${payload.method} payment ${invoiceCurrency} ${newTx.amount.toFixed(2)} (${receiptNum})`,
      result: 'Success',
    });
    const pendingOp = createPendingOperation({
      entityType: 'payment',
      entityId: newTx.id,
      operationType: 'create',
      payload: { transaction: newTx },
      idempotencyKey: idemKey,
      deviceId: deviceIdRef.current,
    });
    const collectionFulfilments = buildCollectionFulfilOperations(
      targetInvoice,
      newTx
    );
    const fulfilOps = collectionFulfilments.map(
      (fulfilment) => fulfilment.operation
    );

    await atomicFinancialCommit({
      payments: [newTx],
      invoices: [nextInvoice],
      custodyAccounts: updatedCustody ? [updatedCustody] : undefined,
      auditLogs: [auditEntry],
      pendingOperations: [pendingOp, ...fulfilOps],
    });

    applyLocalCollectionFulfilment(
      collectionFulfilments.map((fulfilment) => fulfilment.request)
    );
    processedFinancialKeysRef.current.add(idemKey);
    processedPaymentResultsRef.current.set(idemKey, newTx);
    setTransactions((prev) => [newTx, ...prev]);
    setInvoices((prev) =>
      prev.map((inv) => (inv.id === nextInvoice.id ? nextInvoice : inv))
    );
    if (updatedCustody) {
      setCustodyAccounts((prev) =>
        prev.map((acc) =>
          acc.id === updatedCustody!.id ? updatedCustody! : acc
        )
      );
    }
    setAuditLogs((prev) => [auditEntry, ...prev]);
    const nextOps = [pendingOp, ...fulfilOps, ...pendingOpsRef.current];
    pendingOpsRef.current = nextOps;
    setPendingOperations(nextOps);

    setReceiptModalTx(newTx);
    return newTx;
  };

  const handleIssueRefund = async (payload: {
    invoiceId: string;
    patientId: string;
    amount: number;
    refundChannel: RefundChannel;
    linkedPaymentId?: string;
    notes: string;
    idempotencyKey?: string;
    proofAttachment?: {
      id: string;
      fileName: string;
      mimeType: string;
      dataUrl: string;
      fileSize: string;
    };
  }): Promise<PaymentTransaction | null> => {
    if (!canIssueRefunds(currentRole) || !currentUser) {
      captureTechnicalIssue({
        category: 'Auth',
        severity: 'High',
        module: 'handleIssueRefund',
        description: `Unauthorized refund attempt blocked for role ${currentRole}`,
        errorCode: 'ERR_FORBIDDEN_REFUND',
      });
      throw new Error(
        locale === 'ar'
          ? 'غير مصرح لهذا الدور بتنفيذ الاسترداد.'
          : 'Your role is not authorized to issue refunds.'
      );
    }

    const targetInvoice = invoices.find((inv) => inv.id === payload.invoiceId);
    if (!targetInvoice) {
      throw new Error('Invoice not found.');
    }
    const refundCents = toCents(payload.amount);
    if (refundCents <= 0 || refundCents > toCents(targetInvoice.paidAmount)) {
      throw new Error(
        locale === 'ar'
          ? 'مبلغ الاسترداد غير صالح أو يتجاوز الرصيد المدفوع.'
          : 'Refund amount exceeds refundable paid invoice balance.'
      );
    }
    if (
      payload.refundChannel === 'InstaPay' &&
      !payload.proofAttachment?.dataUrl
    ) {
      throw new Error(
        locale === 'ar'
          ? 'إرفاق صورة إثبات InstaPay إلزامي قبل تأكيد الاسترداد.'
          : 'InstaPay screenshot proof is mandatory for InstaPay refunds.'
      );
    }

    const idemKey =
      payload.idempotencyKey ?? createEntityId(`idem-rfd-${payload.invoiceId}`);
    if (processedFinancialKeysRef.current.has(idemKey)) {
      return null;
    }

    const shouldTryServer = typeof navigator === 'undefined' || navigator.onLine;
    if (shouldTryServer) {
      try {
        const res = await fetch('/api/refunds', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'x-device-id': deviceIdRef.current,
          },
          body: JSON.stringify({
            deviceId: deviceIdRef.current,
            invoiceId: payload.invoiceId,
            patientId: payload.patientId,
            amount: fromCents(refundCents),
            refundChannel: payload.refundChannel,
            linkedPaymentId: payload.linkedPaymentId,
            notes: payload.notes,
            idempotencyKey: idemKey,
            proofAttachment: payload.proofAttachment,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          transaction?: PaymentTransaction;
          invoice?: Invoice;
          updatedCustody?: CashCustodyAccount | null;
          attachment?: MedicalAttachmentRecord | null;
          errorCode?: string;
          error?: string;
        };

        if (!res.ok || !data.ok || !data.transaction || !data.invoice) {
          const code = data.errorCode || 'ERR_REFUND_REJECTED';
          const readable =
            code === 'ERR_INSUFFICIENT_CUSTODY_CASH'
              ? locale === 'ar'
                ? 'الرصيد النقدي في الدرج غير كافٍ لتغطية هذا الاسترداد.'
                : 'Insufficient cash in active Custody drawer for this Cash refund.'
              : code === 'ERR_NO_OPEN_CUSTODY_DRAWER'
                ? locale === 'ar'
                  ? 'يجب فتح درج عهدة نقدية قبل تنفيذ الاسترداد النقدي.'
                  : 'Open a Cash Custody drawer before issuing a Cash refund.'
                : data.error || code;
          throw new Error(readable);
        }

        processedFinancialKeysRef.current.add(idemKey);
        processedPaymentResultsRef.current.set(idemKey, data.transaction);
        await atomicFinancialCommit({
          payments: [data.transaction],
          invoices: [data.invoice],
          custodyAccounts: data.updatedCustody ? [data.updatedCustody] : undefined,
          attachments: data.attachment ? [data.attachment] : undefined,
        });

        setTransactions((prev) => [data.transaction!, ...prev]);
        setInvoices((prev) =>
          prev.map((inv) => (inv.id === data.invoice!.id ? data.invoice! : inv))
        );
        if (data.updatedCustody) {
          setCustodyAccounts((prev) =>
            prev.map((acc) =>
              acc.id === data.updatedCustody!.id ? data.updatedCustody! : acc
            )
          );
        }
        if (data.attachment) {
          const att = data.attachment;
          setAttachments((prev) => [att, ...prev]);
          setPatients((prev) =>
            prev.map((pat) => {
              if (pat.id !== att.patientId) return pat;
              const nextPat = {
                ...pat,
                documents: [
                  {
                    id: att.id,
                    title: att.title,
                    category: att.category,
                    uploadedAt: att.uploadedAt,
                    fileSize: att.fileSize,
                    notes: att.notes,
                    mimeType: att.mimeType,
                    dataUrl: att.dataUrl,
                  },
                  ...pat.documents,
                ],
              };
              void putEntityRecord(STORES.PATIENTS, nextPat);
              return nextPat;
            })
          );
        }

        setReceiptModalTx(data.transaction);
        await applyServerSnapshot(currentUser.role);
        return data.transaction;
      } catch (err) {
        const isNetworkError =
          err instanceof TypeError ||
          (typeof navigator !== 'undefined' && !navigator.onLine);
        if (!isNetworkError) {
          captureTechnicalIssue({
            category: 'Financial',
            severity: 'High',
            module: 'handleIssueRefund',
            description:
              err instanceof Error ? err.message : 'Refund rejected by server.',
            errorCode: 'ERR_REFUND_SERVER',
          });
          throw err;
        }
      }
    }

    // Offline atomic IDB refund commit path
    const invoiceCurrency: CurrencyCode = resolveInvoiceCurrency(targetInvoice);
    const actorEmployeeId = resolveEmployeeId(currentUser.employeeId);
    let updatedCustody: CashCustodyAccount | undefined;
    if (payload.refundChannel === 'Cash') {
      const openDrawer = findActiveOpenCustodyAccount(
        custodyAccounts,
        actorEmployeeId,
        invoiceCurrency
      );
      if (!openDrawer) {
        throw new Error(
          locale === 'ar'
            ? `لا يوجد درج عهدة نقدية مفتوح بعملة ${invoiceCurrency} لهذا الموظف.`
            : `Open a Cash Custody drawer in ${invoiceCurrency} before issuing a Cash refund.`
        );
      }
      const recon = computeCustodyReconciliation(openDrawer);
      if (refundCents > toCents(recon.expectedCash)) {
        throw new Error(
          locale === 'ar'
            ? 'الرصيد النقدي في الدرج غير كافٍ لتغطية الاسترداد النقدي.'
            : 'Insufficient cash in active Custody drawer for this Cash refund.'
        );
      }
      updatedCustody = {
        ...openDrawer,
        cashRefunds: addCurrency(
          openDrawer.cashRefunds ?? 0,
          fromCents(refundCents)
        ),
      };
    }

    const receiptNum = generateReceiptNumber('Refund', TODAY_DATE);
    const txId = createEntityId('tx');
    let newAttachment: MedicalAttachmentRecord | undefined;
    if (payload.refundChannel === 'InstaPay' && payload.proofAttachment) {
      newAttachment = {
        id: payload.proofAttachment.id,
        patientId: payload.patientId,
        title: `InstaPay Refund Proof — ${receiptNum}`,
        category: 'InstaPay Refund Proof',
        uploadedAt: TODAY_DATE,
        fileSize: payload.proofAttachment.fileSize,
        notes: `Evidence uploaded by ${currentUser.displayName} for ${targetInvoice.invoiceNumber}`,
        mimeType: payload.proofAttachment.mimeType,
        dataUrl: payload.proofAttachment.dataUrl,
        invoiceId: targetInvoice.id,
        paymentTransactionId: txId,
        uploadedByEmployeeId: actorEmployeeId,
      };
    }

    const newTx: PaymentTransaction = {
      id: txId,
      receiptNumber: receiptNum,
      invoiceId: payload.invoiceId,
      patientId: payload.patientId,
      currency: invoiceCurrency,
      amount: fromCents(refundCents),
      method: payload.refundChannel === 'Cash' ? 'Cash' : 'Bank Transfer',
      type: 'Refund',
      date: TODAY_DATE,
      timestamp: new Date().toTimeString().slice(0, 5),
      collectedByEmployeeId: actorEmployeeId,
      authorizedByEmployeeId: currentUser.id,
      authorizedByName: currentUser.displayName,
      refundChannel: payload.refundChannel,
      linkedPaymentId: payload.linkedPaymentId,
      refundProofAttachmentId: newAttachment?.id,
      proofFileName: payload.proofAttachment?.fileName,
      notes: payload.notes,
      idempotencyKey: idemKey,
      reprintCount: 0,
    };

    const nextInvoice = computeUpdatedInvoiceTotals(
      targetInvoice,
      newTx.amount,
      'Refund'
    );
    const auditEntry = createAuditLogEntry({
      actor: currentUser.displayName,
      actorRole: currentUser.role,
      deviceId: deviceIdRef.current,
      entityType: 'payment',
      entityId: newTx.id,
      action: 'refund',
      summary: `Offline ${payload.refundChannel} refund $${newTx.amount.toFixed(2)} (${receiptNum})`,
      result: 'Success',
    });
    const pendingOp = createPendingOperation({
      entityType: 'payment',
      entityId: newTx.id,
      operationType: 'create',
      payload: {
        transaction: newTx,
        proofAttachment: payload.proofAttachment,
      },
      idempotencyKey: idemKey,
      deviceId: deviceIdRef.current,
    });

    await atomicFinancialCommit({
      payments: [newTx],
      invoices: [nextInvoice],
      custodyAccounts: updatedCustody ? [updatedCustody] : undefined,
      attachments: newAttachment ? [newAttachment] : undefined,
      auditLogs: [auditEntry],
      pendingOperations: [pendingOp],
    });

    processedFinancialKeysRef.current.add(idemKey);
    processedPaymentResultsRef.current.set(idemKey, newTx);
    setTransactions((prev) => [newTx, ...prev]);
    setInvoices((prev) =>
      prev.map((inv) => (inv.id === nextInvoice.id ? nextInvoice : inv))
    );
    if (updatedCustody) {
      setCustodyAccounts((prev) =>
        prev.map((acc) =>
          acc.id === updatedCustody!.id ? updatedCustody! : acc
        )
      );
    }
    if (newAttachment) {
      setAttachments((prev) => [newAttachment!, ...prev]);
    }
    setAuditLogs((prev) => [auditEntry, ...prev]);
    const nextOps = [pendingOp, ...pendingOpsRef.current];
    pendingOpsRef.current = nextOps;
    setPendingOperations(nextOps);

    setReceiptModalTx(newTx);
    return newTx;
  };

  const handleRecordHandover = async (
    handover: CashHandover
  ): Promise<boolean> => {
    if (!canAccessCashier(currentRole) || !currentUser) return false;
    const idemKey = `handover:${handover.id}`;

    if (typeof navigator === 'undefined' || navigator.onLine) {
      try {
        const res = await fetch('/api/custody/handover', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'x-device-id': deviceIdRef.current,
          },
          body: JSON.stringify({
            deviceId: deviceIdRef.current,
            handover,
            idempotencyKey: idemKey,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          handover?: CashHandover;
          updatedAccounts?: CashCustodyAccount[];
          error?: string;
        };
        if (!res.ok || !data.ok || !data.handover || !data.updatedAccounts) {
          throw new Error(data.error || 'Cash handover rejected by server.');
        }

        await atomicFinancialCommit({
          handovers: [data.handover],
          custodyAccounts: data.updatedAccounts,
        });
        setHandovers((prev) => [data.handover!, ...prev]);
        setCustodyAccounts((prev) =>
          prev.map(
            (acc) =>
              data.updatedAccounts!.find((u) => u.id === acc.id) ?? acc
          )
        );
        await applyServerSnapshot(currentUser.role);
        return true;
      } catch (err) {
        const isNetworkError =
          err instanceof TypeError ||
          (typeof navigator !== 'undefined' && !navigator.onLine);
        if (!isNetworkError) {
          throw err;
        }
      }
    }

    // Offline handover commit (currency-matched)
    const hoCurrency: CurrencyCode = handover.currency ?? 'USD';
    const fromAcc = findActiveOpenCustodyAccount(
      custodyAccounts,
      handover.fromEmployeeId,
      hoCurrency
    );
    if (!fromAcc) {
      throw new Error(`Source ${hoCurrency} custody drawer is closed or missing.`);
    }
    const recon = computeCustodyReconciliation(fromAcc);
    if (toCents(handover.actualAmount) > toCents(recon.expectedCash)) {
      throw new Error('Handover exceeds source drawer expected cash.');
    }

    const updatedFrom: CashCustodyAccount = {
      ...fromAcc,
      cashHandedOver: addCurrency(fromAcc.cashHandedOver, handover.actualAmount),
    };
    const updatedAccs: CashCustodyAccount[] = [updatedFrom];
    const toAcc = findActiveOpenCustodyAccount(
      custodyAccounts,
      handover.toEmployeeId,
      hoCurrency
    );
    if (toAcc) {
      updatedAccs.push({
        ...toAcc,
        cashReceivedFromHandover: addCurrency(
          toAcc.cashReceivedFromHandover ?? 0,
          handover.actualAmount
        ),
      });
    }

    const auditEntry = createAuditLogEntry({
      actor: currentUser.displayName,
      actorRole: currentUser.role,
      deviceId: deviceIdRef.current,
      entityType: 'cash_handover',
      entityId: handover.id,
      action: 'handover',
      summary: `Offline handover $${handover.actualAmount.toFixed(2)} to ${handover.toEmployeeName}`,
      result: 'Success',
    });
    const pendingOp = createPendingOperation({
      entityType: 'cash_handover',
      entityId: handover.id,
      operationType: 'create',
      payload: { handover },
      idempotencyKey: idemKey,
      deviceId: deviceIdRef.current,
    });

    await atomicFinancialCommit({
      handovers: [handover],
      custodyAccounts: updatedAccs,
      auditLogs: [auditEntry],
      pendingOperations: [pendingOp],
    });

    setHandovers((prev) => [handover, ...prev]);
    setCustodyAccounts((prev) =>
      prev.map((acc) => updatedAccs.find((u) => u.id === acc.id) ?? acc)
    );
    setAuditLogs((prev) => [auditEntry, ...prev]);
    const nextOps = [pendingOp, ...pendingOpsRef.current];
    pendingOpsRef.current = nextOps;
    setPendingOperations(nextOps);
    return true;
  };

  const handleCloseEmployeeCustody = async (
    accountId: string,
    actualCountedCash: number
  ): Promise<boolean> => {
    if (!canCloseCustody(currentRole) || !currentUser) {
      captureTechnicalIssue({
        category: 'Auth',
        severity: 'High',
        module: 'handleCloseEmployeeCustody',
        description: `Unauthorized Close Custody blocked for role ${currentRole}`,
        errorCode: 'ERR_FORBIDDEN_OWNER_ONLY',
      });
      throw new Error(
        locale === 'ar'
          ? 'إغلاق العهدة النقدية مقتصر على مالك العيادة فقط.'
          : 'Only the Clinic Owner is authorized to close employee cash custody.'
      );
    }

    if (typeof navigator === 'undefined' || navigator.onLine) {
      try {
        const res = await fetch('/api/custody/close', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'x-device-id': deviceIdRef.current,
          },
          body: JSON.stringify({
            deviceId: deviceIdRef.current,
            accountId,
            actualCountedCash,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          account?: CashCustodyAccount;
          error?: string;
        };
        if (!res.ok || !data.ok || !data.account) {
          throw new Error(data.error || 'Unable to close cash custody drawer.');
        }
        await putEntityRecord(STORES.CASH_CUSTODY_ACCOUNTS, data.account);
        setCustodyAccounts((prev) =>
          prev.map((acc) => (acc.id === data.account!.id ? data.account! : acc))
        );
        await applyServerSnapshot(currentUser.role);
        return true;
      } catch (err) {
        const isNetworkError =
          err instanceof TypeError ||
          (typeof navigator !== 'undefined' && !navigator.onLine);
        if (!isNetworkError) {
          throw err;
        }
      }
    }

    // Offline Owner-only Close Custody
    const target = custodyAccounts.find((a) => a.id === accountId);
    if (!target || target.status === 'Closed') return false;
    const closedAccount: CashCustodyAccount = {
      ...target,
      actualCountedCash: fromCents(toCents(actualCountedCash)),
      status: 'Closed',
      closedAt: new Date().toTimeString().slice(0, 5),
    };
    const auditEntry = createAuditLogEntry({
      actor: currentUser.displayName,
      actorRole: currentUser.role,
      deviceId: deviceIdRef.current,
      entityType: 'cash_custody',
      entityId: accountId,
      action: 'close',
      summary: `Offline close custody ($${closedAccount.actualCountedCash?.toFixed(2)})`,
      result: 'Success',
    });
    const pendingOp = createPendingOperation({
      entityType: 'cash_custody',
      entityId: accountId,
      operationType: 'update',
      payload: { account: closedAccount },
      deviceId: deviceIdRef.current,
    });
    await atomicFinancialCommit({
      custodyAccounts: [closedAccount],
      auditLogs: [auditEntry],
      pendingOperations: [pendingOp],
    });
    setCustodyAccounts((prev) =>
      prev.map((acc) => (acc.id === accountId ? closedAccount : acc))
    );
    setAuditLogs((prev) => [auditEntry, ...prev]);
    const nextOps = [pendingOp, ...pendingOpsRef.current];
    pendingOpsRef.current = nextOps;
    setPendingOperations(nextOps);
    return true;
  };

  const handleReprintReceipt = async (txId: string): Promise<void> => {
    if (!canAccessCashier(currentRole) || !currentUser) return;

    if (typeof navigator === 'undefined' || navigator.onLine) {
      try {
        const res = await fetch(
          `/api/receipts/${encodeURIComponent(txId)}/reprint`,
          {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              'x-device-id': deviceIdRef.current,
            },
            body: JSON.stringify({ deviceId: deviceIdRef.current }),
          }
        );
        const data = (await res.json()) as {
          ok?: boolean;
          transaction?: PaymentTransaction;
        };
        if (res.ok && data.ok && data.transaction) {
          const updatedTx = data.transaction;
          setTransactions((prev) =>
            prev.map((t) => (t.id === updatedTx.id ? updatedTx : t))
          );
          setReceiptModalTx(updatedTx);
          await putEntityRecord(STORES.PAYMENTS, updatedTx).catch(() => {});
          await applyServerSnapshot(currentUser.role);
          return;
        }
      } catch {
        // Fallback to local reprint count update below
      }
    }

    const existing = transactions.find((t) => t.id === txId);
    if (!existing) return;
    const nowIso = new Date().toISOString();
    const updatedTx: PaymentTransaction = {
      ...existing,
      reprintCount: (existing.reprintCount ?? 0) + 1,
      lastReprintedAt: nowIso,
      lastReprintedBy: currentUser.displayName,
    };
    setTransactions((prev) =>
      prev.map((t) => (t.id === txId ? updatedTx : t))
    );
    setReceiptModalTx(updatedTx);
    await putEntityRecord(STORES.PAYMENTS, updatedTx).catch(() => {});
    const auditEntry = createAuditLogEntry({
      actor: currentUser.displayName,
      actorRole: currentUser.role,
      deviceId: deviceIdRef.current,
      entityType: 'receipt_reprint',
      entityId: txId,
      action: 'reprint',
      summary: `Reprinted receipt ${existing.receiptNumber} (copy #${updatedTx.reprintCount})`,
      result: 'Success',
    });
    setAuditLogs((prev) => [auditEntry, ...prev]);
    await putEntityRecord(STORES.AUDIT_LOGS, auditEntry).catch(() => {});
  };

  const handleTriggerEscPos = async (
    txId?: string,
    isTest = false
  ): Promise<EscPosBridgePreview | null> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error(
        locale === 'ar'
          ? 'المتصفح غير متصل بالخادم؛ استخدم طباعة المتصفح الحرارية 80mm.'
          : 'Offline mode: ESC/POS server bridge unreachable. Use Browser 80mm Print.'
      );
    }
    const res = await fetch('/api/printer/escpos', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'x-device-id': deviceIdRef.current,
      },
      body: JSON.stringify({
        deviceId: deviceIdRef.current,
        txId,
        isTest,
      }),
    });
    const data = (await res.json()) as EscPosBridgePreview & {
      ok?: boolean;
      error?: string;
      settings?: ClinicSettings;
    };
    if (!res.ok || !data.ok) {
      throw new Error(data.error || 'Unable to invoke ESC/POS printer bridge.');
    }
    if (data.settings) {
      setClinicSettings(data.settings);
      await putClinicSettings(data.settings).catch(() => {});
    }
    return {
      simulated: data.simulated,
      printerModel: data.printerModel,
      paperWidthMm: data.paperWidthMm,
      openCashDrawerCommand: data.openCashDrawerCommand,
      cutCommand: data.cutCommand,
      hexPreview: data.hexPreview,
      textPreview: data.textPreview,
      timestamp: data.timestamp,
    };
  };

  const handleTestPrinterBridge = async (): Promise<EscPosBridgePreview> => {
    const preview = await handleTriggerEscPos(undefined, true);
    if (!preview) {
      throw new Error('Unable to generate ESC/POS test preview.');
    }
    return preview;
  };

  const handleResolveConflict = (
    operationId: string,
    action: ConflictResolutionAction
  ) => {
    const conflictOp = pendingOperations.find(
      (op) => op.operationId === operationId
    );
    if (!conflictOp) return;

    const payload = conflictOp.payload as
      | { appointment?: Appointment }
      | Appointment;
    const localAppt =
      payload &&
      typeof payload === 'object' &&
      'appointment' in payload &&
      payload.appointment
        ? payload.appointment
        : (payload as Appointment);

    if (!localAppt?.id) return;

    const resolvedOriginal: PendingSyncOperation = {
      ...conflictOp,
      status: 'synced',
      errorDetails: undefined,
      conflict: undefined,
    };
    void putPendingOperation(resolvedOriginal);

    const baseRemainingOps = pendingOpsRef.current.map((op) =>
      op.operationId === operationId ? resolvedOriginal : op
    );
    pendingOpsRef.current = baseRemainingOps;
    setPendingOperations(baseRemainingOps);

    if (action === 'cancel-local') {
      handleUpdateAppointmentStatus(localAppt.id, 'cancelled');
      return;
    }

    if (action === 'override-local') {
      const overrideOp = createPendingOperation({
        entityType: 'appointment',
        entityId: localAppt.id,
        operationType: 'update',
        payload: { appointment: localAppt, forceOverride: true },
        deviceId: deviceIdRef.current,
      });
      const nextOps = [overrideOp, ...baseRemainingOps];
      pendingOpsRef.current = nextOps;
      setPendingOperations(nextOps);
      void putPendingOperation(overrideOp);

      const auditEntry = createAuditLogEntry({
        actor: currentUser?.displayName ?? 'Reception Supervisor',
        actorRole: currentUser?.role ?? 'receptionist',
        deviceId: deviceIdRef.current,
        entityType: 'appointment',
        entityId: localAppt.id,
        action: 'sync_resolve',
        summary: `Resolved multi-device conflict by keeping local slot ${formatHourTime(
          localAppt.startHour
        )}`,
      });
      setAuditLogs((prev) => [auditEntry, ...prev]);
      void putEntityRecord(STORES.AUDIT_LOGS, auditEntry);
      if (isOnline) void runSync(nextOps);
      return;
    }

    const candidateHours = [
      12, 12.5, 13, 13.5, 14, 14.5, 15, 15.5, 16, 16.5, 17, 17.5,
    ];
    const roomsToCheck: TreatmentRoom[] =
      localAppt.visitType === 'Home Visit'
        ? ['Home Visit']
        : ['Room 1', 'Room 2'];

    const poolAppointments = conflictOp.conflict?.conflictingAppointment
      ? [...appointments, conflictOp.conflict.conflictingAppointment]
      : appointments;

    let chosenHour = 16;
    let chosenRoom = localAppt.room;
    outer: for (const hr of candidateHours) {
      for (const rm of roomsToCheck) {
        const res = detectAppointmentConflict(
          poolAppointments,
          {
            date: localAppt.date,
            startHour: hr,
            durationMinutes: localAppt.durationMinutes,
            therapistId: localAppt.therapistId,
            room: rm,
            visitType: localAppt.visitType,
          },
          localAppt.id
        );
        if (!res.hasConflict) {
          chosenHour = hr;
          chosenRoom = rm;
          break outer;
        }
      }
    }

    handleRescheduleAppointment(localAppt.id, {
      date: localAppt.date,
      startHour: chosenHour,
      therapistId: localAppt.therapistId,
      room: chosenRoom,
      visitType: localAppt.visitType,
    });
  };

  // Fail-closed local crypto/IDB protection notice
  if (persistenceError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas p-6 text-ink dark:bg-canvas dark:text-ink">
        <div
          role="alert"
          className="glass-panel-strong max-w-lg rounded-2xl border border-danger-line bg-white p-6 shadow-md space-y-3 dark:border-danger-line/40 dark:bg-surface"
        >
          <div className="flex items-center gap-2.5 text-danger dark:text-danger">
            <ShieldAlert className="h-6 w-6 shrink-0" />
            <h1 className="typo-section-title">
              {locale === 'ar'
                ? 'تعذر فك تشفير المخزن المحلي الآمن'
                : 'Fail-Closed Encrypted Storage Error'}
            </h1>
          </div>
          <p className="typo-body text-ink-muted dark:text-ink-muted">
            {persistenceError.message}
          </p>
          <p className="typo-helper text-ink-muted dark:text-ink-muted">
            {locale === 'ar'
              ? 'يرجى التحقق من سياق التصفح الآمن (Web Crypto HTTPS/localhost) وعدم تعطيل IndexedDB.'
              : 'Clinic OS refuses to store unencrypted PHI or financial data. Ensure Web Crypto & IndexedDB are available.'}
          </p>
        </div>
      </div>
    );
  }

  if (!isHydrated || !authChecked) {
    return <PhysioFullscreenLoader locale={locale} />;
  }

  // Real Password-Verified Authentication Gate
  if (!authSession || !currentUser) {
    return (
      <I18nProvider locale={locale} setLocale={setLocale}>
        <AuthGate
          locale={locale}
          onChangeLocale={setLocale}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          deviceId={deviceId}
          onAuthenticated={(sess) => {
            void handleAuthenticated(sess);
          }}
          onAuthFailureReport={(message, code) => {
            captureTechnicalIssue({
              category: 'Auth',
              severity: 'Medium',
              module: 'AuthGate',
              description: message,
              errorCode: code,
            });
          }}
        />
      </I18nProvider>
    );
  }

  // Temporary-password sessions may only reach the change-password form. The
  // API enforces the same restriction independently of this UI branch.
  if (currentUser.mustChangePassword) {
    return (
      <I18nProvider locale={locale} setLocale={setLocale}>
        <ChangePasswordView
          session={authSession}
          deviceId={deviceId}
          onPasswordChanged={(session) => {
            void handleAuthenticated(session);
          }}
          onSignOut={() => {
            void handleLogout();
          }}
        />
      </I18nProvider>
    );
  }

  const screenHeader = SCREEN_TITLES_BY_LOCALE[locale][activeScreen];
  const receiptInvoice = receiptModalTx
    ? invoices.find((inv) => inv.id === receiptModalTx.invoiceId) ?? null
    : null;
  const receiptPatient = receiptModalTx
    ? patientsById[receiptModalTx.patientId] ?? null
    : null;
  const receiptProofAttachment = receiptModalTx?.refundProofAttachmentId
    ? attachments.find(
        (att) => att.id === receiptModalTx.refundProofAttachmentId
      ) ?? null
    : null;

  return (
    <I18nProvider locale={locale} setLocale={setLocale}>
      <div className="app-shell flex text-ink">
        <Sidebar
          activeScreen={activeScreen}
          onSelectScreen={handleSelectScreen}
          currentRole={currentRole}
          currentUser={currentUser}
          mobileOpen={mobileNavOpen}
          onCloseMobile={() => setMobileNavOpen(false)}
          onLogout={requestLogout}
          waitingCount={summary.waitingCount}
        />

        <div className="flex min-w-0 min-h-0 flex-1 flex-col overflow-hidden">
          <TopHeader
            searchQuery={searchQuery}
            onChangeSearch={setSearchQuery}
            liveStatus={liveStatus}
            onChangeLiveStatus={handleChangeLiveStatus}
            currentUser={currentUser}
            onLogout={requestLogout}
            onOpenMonitoring={
              canAccessTechnicalMonitoring(currentRole)
                ? () => handleSelectScreen('monitoring')
                : undefined
            }
            darkMode={darkMode}
            onToggleDarkMode={() => setDarkMode((d) => !d)}
            onOpenMobileNav={() => setMobileNavOpen(true)}
            patients={patients}
            waitingAppointments={waitingAppointments}
            onJumpToPatient={handleJumpToPatient}
            connectivityStatus={connectivityStatus}
            pendingSyncCount={pendingSyncCount}
            conflictCount={conflictCount}
            onOpenSyncDrawer={() => setSyncDrawerOpen(true)}
          />

          <main className="app-main min-w-0 flex-1 p-3 sm:p-4 lg:p-4">
            <div className="mx-auto w-full max-w-[var(--layout-content-max)] space-y-5">
            {/* Multi-device Conflict Banner */}
            {conflictCount > 0 && (
              <div
                role="alert"
                className="flex flex-col gap-2 rounded-card border border-danger-line bg-danger-bg px-4 py-3 typo-label text-danger sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-center gap-2 font-medium">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>
                    {locale === 'ar'
                      ? `تم رصد ${conflictCount} تعارض في المواعيد بين عدة أجهزة أثناء المزامنة. يلزم الحل الصريح.`
                      : `${conflictCount} multi-device appointment conflict(s) detected during synchronization. Explicit resolution required.`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSyncDrawerOpen(true)}
                  className="typo-btn typo-control h-8 rounded-control bg-danger px-3 text-white hover:bg-danger/90 self-start sm:self-auto dark:bg-danger"
                >
                  {locale === 'ar' ? 'حل التعارض' : 'Resolve Conflict'}
                </button>
              </div>
            )}

            {/* Mobile Search Input */}
            <div className="md:hidden">
              <label htmlFor="mobile-clinic-search" className="sr-only">
                {locale === 'ar'
                  ? 'ابحث عن مريض أو تشخيص'
                  : 'Search patients or diagnosis'}
              </label>
              <input
                id="mobile-clinic-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  locale === 'ar'
                    ? 'ابحث عن مريض، رقم ملف، أو تشخيص...'
                    : 'Search patient, ID, or diagnosis...'
                }
                className="h-11 w-full rounded-control border border-line bg-surface px-3 typo-control font-normal text-ink placeholder:text-ink-muted"
              />
            </div>

            {/* Page Header */}
            <div className={`flex flex-col sm:flex-row sm:items-end sm:justify-between ${activeScreen === 'reception' ? 'gap-2 border-b border-line pb-4' : 'gap-1'}`}>
              <div>
                <h1 className="typo-page-title text-ink">
                  {screenHeader.title}
                </h1>
                <p className="typo-body text-ink-muted">
                  {screenHeader.subtitle}
                </p>
              </div>
              <div className={`typo-helper text-ink-muted ${activeScreen === 'reception' ? 'inline-flex w-fit items-center gap-2 rounded-control border border-line bg-surface px-3 py-2' : ''}`}>
                {activeScreen === 'reception' && (
                  <CalendarDays className="h-4 w-4 shrink-0 text-accent-text" aria-hidden="true" />
                )}
                <span className="font-mono-data ltr-isolate">{TODAY_DATE}</span>
              </div>
            </div>

            {/* Module Views */}
            {activeScreen === 'overview' && (
              <OverviewView
                role={currentRole}
                currentUser={currentUser}
                patients={patients}
                therapists={therapists}
                plans={plans}
                sessions={sessions}
                appointments={appointments}
                invoices={invoices}
                transactions={transactions}
                custodyAccounts={custodyAccounts}
                handovers={handovers}
                auditLogs={auditLogs}
                technicalIssues={technicalIssues}
                collectionRequests={collectionRequests}
                activeCurrency={clinicSettings.activeCurrency ?? 'EGP'}
                summary={summary}
                connectivityStatus={connectivityStatus}
                pendingSyncCount={pendingSyncCount}
                conflictCount={conflictCount}
                liveStatus={liveStatus}
                onNavigate={handleSelectScreen}
                onQuickRegister={() =>
                  setRegisterModal({ open: true, mode: 'quick' })
                }
                onWalkIn={() =>
                  setRegisterModal({ open: true, mode: 'walk-in' })
                }
                onOpenSession={handleOpenSessionWorkspace}
                onJumpToPatient={handleJumpToPatient}
                onChangeLiveStatus={handleChangeLiveStatus}
                onOpenAppointment={handleOpenAppointment}
                onUpdateAppointmentStatus={handleUpdateAppointmentStatus}
                canOpenCashier={canAccessCashier(currentRole)}
                onOpenCashier={handleOpenCashier}
                onCancelCollectionRequest={
                  canCollect ? handleCancelCollectionRequest : undefined
                }
              />
            )}

            {activeScreen === 'reception' && (
              <div className="space-y-5">
                <MetricTiles summary={summary} />
                <ReceptionBoard
                  appointments={todaysFilteredAppointments}
                  patientsById={patientsById}
                  therapists={therapists}
                  plansById={plansById}
                  sessions={sessions}
                  summary={summary}
                  statusFilter={statusFilter}
                  onChangeStatusFilter={setStatusFilter}
                  density={density}
                  onChangeDensity={setDensity}
                  onOpenQuickRegister={() =>
                    setRegisterModal({ open: true, mode: 'quick' })
                  }
                  onOpenWalkIn={() =>
                    setRegisterModal({ open: true, mode: 'walk-in' })
                  }
                  onUpdateAppointmentStatus={handleUpdateAppointmentStatus}
                  onOpenPatientEmr={handleJumpToPatient}
                  onOpenSessionWorkspace={handleOpenSessionWorkspace}
                  canManageFlow={canManageAppointmentFlow(currentRole)}
                  canOpenCashier={canAccessCashier(currentRole)}
                  collectionRequests={collectionRequests}
                  onOpenCashier={handleOpenCashier}
                  onCancelCollectionRequest={handleCancelCollectionRequest}
                  onUpdateTherapistStatus={handleUpdateTherapistStatus}
                  onClearFilters={() => {
                    setStatusFilter('all');
                    setSearchQuery('');
                  }}
                  hasActiveFilters={
                    statusFilter !== 'all' || searchQuery.trim().length > 0
                  }
                />
              </div>
            )}

            {activeScreen === 'appointments' && (
              <AppointmentsView
                role={currentRole}
                currentUser={currentUser}
                appointments={appointments}
                patients={patients}
                therapists={therapists}
                plans={plans}
                isOnline={isOnline}
                onBookAppointment={handleBookAppointment}
                onRescheduleAppointment={handleRescheduleAppointment}
                onUpdateStatus={handleUpdateAppointmentStatus}
                focusedAppointmentId={focusedAppointmentId}
              />
            )}

            {activeScreen === 'patients' && (
              <PatientsEmrView
                currentRole={currentRole}
                currentUser={currentUser}
                patients={patients}
                selectedPatientId={selectedPatientId}
                onSelectPatient={setSelectedPatientId}
                plans={plans}
                planVersions={planVersions}
                sessions={sessions}
                therapists={therapists}
                invoices={invoices}
                attachments={attachments}
                bodyAnnotations={bodyAnnotations}
                selectedBodyModelId={clinicSettings.selectedBodyModelId}
                onSaveBodyAnnotation={handleSaveBodyAnnotation}
                onOpenCashier={
                  canAccessCashier(currentRole) ? handleOpenCashier : undefined
                }
                onOpenRegisterPatient={() =>
                  setRegisterModal({ open: true, mode: 'quick' })
                }
                onAddClinicalNote={handleAddClinicalNote}
                onAddDocument={handleAddDocument}
                onUpdateInitialAssessment={handleUpdateInitialAssessment}
                onUpdatePatient={handleUpdatePatient}
                onSavePlan={handleSavePlan}
              />
            )}

            {activeScreen === 'sessions' && (
              <TreatmentSessionsView
                currentRole={currentRole}
                currentUserName={currentUser?.displayName ?? 'Clinical Staff'}
                sessions={sessions}
                selectedSessionId={selectedSessionId}
                onSelectSession={setSelectedSessionId}
                patients={patients}
                therapists={therapists}
                plans={plans}
                selectedBodyModelId={clinicSettings.selectedBodyModelId}
                bodyAnnotations={bodyAnnotations}
                onSaveBodyAnnotation={handleSaveBodyAnnotation}
                onUpdateSession={handleUpdateSession}
                canOpenCashier={canAccessCashier(currentRole)}
                onOpenCashier={handleOpenCashier}
                collectionRequests={collectionRequests}
                onSubmitCollectionRequest={handleSubmitCollectionRequest}
              />
            )}

            {activeScreen === 'doctor-workspace' &&
              canAccessScreen(currentRole, 'doctor-workspace') && (
                <DoctorWorkspaceView
                  currentRole={currentRole}
                  currentUser={currentUser}
                  patients={patients}
                  appointments={appointments}
                  sessions={sessions}
                  therapists={therapists}
                  plans={plans}
                  bodyAnnotations={bodyAnnotations}
                  selectedSessionId={selectedSessionId}
                  onSelectSession={setSelectedSessionId}
                  onUpdateSession={handleUpdateSession}
                  onOpenPatientEmr={handleJumpToPatient}
                  onOpenAppointment={handleOpenAppointment}
                  onOpenSessionWorkspace={handleOpenSessionWorkspace}
                />
              )}

            {activeScreen === 'cashier' &&
              canAccessScreen(currentRole, 'cashier') && (
                <CashierView
                  currentRole={currentRole}
                  currentUserEmployeeId={currentUser.employeeId}
                  canCollect={canCollect}
                  sessions={sessions}
                  patients={patients}
                  therapists={therapists}
                  plans={plans}
                  packages={EGP_TREATMENT_PACKAGES}
                  invoices={invoices}
                  transactions={transactions}
                  paymentMethods={paymentMethods}
                  discountPolicy={clinicSettings.discountPolicy}
                  activeCurrency={clinicSettings.activeCurrency ?? 'EGP'}
                  custodyAccounts={custodyAccounts}
                  selectedSessionId={selectedCashierSessionId}
                  onSelectSession={setSelectedCashierSessionId}
                  onRecordPayment={handleRecordPayment}
                  onRecordSplitPayment={handleRecordSplitPayment}
                  onApplyDiscount={handleApplyDiscount}
                  onCreateInvoice={handleCreateInvoice}
                  onOpenCustodyDrawer={handleOpenCustodyDrawer}
                  onPrintReceipt={(tx) => setReceiptModalTx(tx)}
                  onReturnToReception={() => setActiveScreen('reception')}
                />
              )}

            {activeScreen === 'custody' &&
              canAccessScreen(currentRole, 'custody') && (
                <CashCustodyView
                  currentRole={currentRole}
                  currentUser={currentUser}
                  accounts={custodyAccounts}
                  handovers={handovers}
                  employees={CLINIC_EMPLOYEES}
                  activeCurrency={clinicSettings.activeCurrency ?? 'EGP'}
                  onOpenCustodyDrawer={handleOpenCustodyDrawer}
                  onRecordHandover={handleRecordHandover}
                  onCloseEmployeeCustody={handleCloseEmployeeCustody}
                />
              )}

            {activeScreen === 'financials' &&
              canAccessScreen(currentRole, 'financials') && (
                <FinancialsView
                  currentRole={currentRole}
                  currentUserEmployeeId={currentUser.employeeId}
                  canCollect={canCollect}
                  invoices={invoices}
                  transactions={transactions}
                  packages={EGP_TREATMENT_PACKAGES}
                  patients={patients}
                  custodyAccounts={custodyAccounts}
                  attachments={attachments}
                  paymentMethods={paymentMethods}
                  discountPolicy={clinicSettings.discountPolicy}
                  activeCurrency={clinicSettings.activeCurrency ?? 'EGP'}
                  onRecordPayment={handleRecordPayment}
                  onRecordSplitPayment={handleRecordSplitPayment}
                  onApplyDiscount={handleApplyDiscount}
                  onIssueRefund={handleIssueRefund}
                  onCreateInvoice={handleCreateInvoice}
                  onOpenCustodyDrawer={handleOpenCustodyDrawer}
                  onPrintReceipt={(tx) => setReceiptModalTx(tx)}
                />
              )}

            {activeScreen === 'settings' && (
              <SettingsView
                currentRole={currentRole}
                clinicSettings={clinicSettings}
                paymentMethods={paymentMethods}
                staffUsers={staffUsers}
                onUpdateBodyModel={handleUpdateBodyModel}
                onUpdateSettings={handleUpdateSettings}
                onSavePaymentMethod={handleSavePaymentMethod}
                onTogglePaymentMethod={handleTogglePaymentMethod}
                onDeletePaymentMethod={handleDeletePaymentMethod}
                onTestPrinterBridge={handleTestPrinterBridge}
                onOpenTechnicalMonitoring={
                  canAccessTechnicalMonitoring(currentRole)
                    ? () => handleSelectScreen('monitoring')
                    : undefined
                }
                darkMode={darkMode}
                onChangeDarkMode={setDarkMode}
                density={density}
                onChangeDensity={setDensity}
                direction={direction}
                onChangeDirection={(dir) => setLocale(dir === 'rtl' ? 'ar' : 'en')}
                connectivityStatus={connectivityStatus}
                pendingSyncCount={pendingSyncCount}
                onOpenSyncDrawer={() => setSyncDrawerOpen(true)}
              />
            )}

            {activeScreen === 'users' && currentUser && canViewStaffDirectory && (
              <UsersView
                currentUser={currentUser}
                users={staffUsers}
                auditLogs={auditLogs}
                canCreateUsers={canCreateUsers}
                canChangeRoles={canChangeRoles}
                canManagePermissions={canManagePermissions}
                onCreateUser={handleCreateStaffUser}
                onChangeRole={handleChangeStaffRole}
                onUpdatePermissions={handleUpdateStaffPermissions}
                onResetPassword={handleResetStaffPassword}
              />
            )}

            {activeScreen === 'audit' &&
              canAccessTechnicalMonitoring(currentRole) && (
                <AuditLogView
                  currentRole={currentRole}
                  auditLogs={auditLogs}
                />
              )}

            {activeScreen === 'monitoring' &&
              canAccessTechnicalMonitoring(currentRole) && (
                <TechnicalMonitoringView
                  issues={technicalIssues}
                  pendingOperations={pendingOperations}
                  connectivityStatus={connectivityStatus}
                  isOnline={isOnline}
                  onUpdateIssue={handleUpdateTechnicalIssue}
                  onReportIssue={captureTechnicalIssue}
                />
              )}
            </div>
          </main>
        </div>

        {/* Patient Quick Registration & Walk-In Modal */}
        <PatientRegisterModal
          open={registerModal.open}
          mode={registerModal.mode}
          role={currentRole}
          existingPatientCodes={patients.map((p) => p.patientCode)}
          onClose={() => setRegisterModal((m) => ({ ...m, open: false }))}
          therapists={therapists}
          appointments={appointments}
          selectedBodyModelId={clinicSettings.selectedBodyModelId}
          enableLifestyleIntake={clinicSettings.enableLifestyleIntake ?? false}
          onRegister={handleRegisterPatient}
        />

        {/* Official Printable Payment & Refund Receipt Modal */}
        <ReceiptPrintModal
          open={Boolean(receiptModalTx)}
          transaction={receiptModalTx}
          invoice={receiptInvoice}
          patient={receiptPatient}
          proofAttachment={receiptProofAttachment}
          printerConfig={clinicSettings.printerConfig}
          onReprintReceipt={handleReprintReceipt}
          onTriggerEscPos={(txId) => handleTriggerEscPos(txId, false)}
          onClose={() => setReceiptModalTx(null)}
        />

        {/* Offline Outbox & Conflict Resolution Drawer */}
        <SyncStatusDrawer
          open={syncDrawerOpen}
          onClose={() => setSyncDrawerOpen(false)}
          connectivityStatus={connectivityStatus}
          isOnline={isOnline}
          isSyncing={isSyncing}
          deviceId={deviceId}
          quarantinedLegacyOperationCount={quarantinedLegacyOperationCount}
          pendingOperations={pendingOperations}
          auditLogs={auditLogs}
          onManualSync={() => {
            void runSync();
          }}
          onResolveConflict={handleResolveConflict}
        />
      </div>
    </I18nProvider>
  );
}
