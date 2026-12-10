import type { PermissionOverrides } from '../utils/permissions';

export type AppointmentStatus =
  | 'scheduled'
  | 'confirmed'
  | 'checked-in'
  | 'waiting'
  | 'late'
  | 'in-session'
  | 'completed'
  | 'cancelled';

export type VisitType = 'In-Clinic' | 'Home Visit';

export type TreatmentRoom = 'Room 1' | 'Room 2' | 'Home Visit';

export type TherapistStatus =
  | 'available'
  | 'in-session'
  | 'home-visit'
  | 'off-duty';

export type ClinicLocation =
  | 'Main Physiotherapy Clinic'
  | 'Westside Rehab Annex'
  | 'Home Care Outreach';

export type DensityMode = 'standard' | 'compact';

export type LanguageDirection = 'ltr' | 'rtl';

export type UserRole =
  | 'owner'
  | 'admin'
  | 'cashier'
  | 'receptionist'
  | 'therapist'
  | 'hr'
  | 'it_support'
  | 'doctor'
  | 'doctor_assistant'
  | 'accountant';

export type CurrencyCode = 'EGP' | 'USD';

export type ScreenId =
  | 'overview'
  | 'reception'
  | 'appointments'
  | 'patients'
  | 'doctor-workspace'
  | 'sessions'
  | 'cashier'
  | 'custody'
  | 'financials'
  | 'users'
  | 'audit'
  | 'settings'
  | 'monitoring';

export type PaymentMethod =
  | 'Cash'
  | 'Card'
  | 'Bank Transfer'
  | 'Insurance'
  | 'InstaPay'
  | 'Split';

export type RefundChannel = 'Cash' | 'InstaPay';

export type BodyModelId = 'standard-neutral' | 'orthopedic-rehab' | 'posture-spine';

export type BodyViewOrientation = 'front' | 'back';

export type BodyAnatomicalRegionId =
  | 'head_neck'
  | 'cervical_spine'
  | 'chest_thorax'
  | 'thoracic_spine'
  | 'abdomen_core'
  | 'lumbar_spine'
  | 'left_shoulder'
  | 'right_shoulder'
  | 'left_upper_arm'
  | 'right_upper_arm'
  | 'left_elbow'
  | 'right_elbow'
  | 'left_forearm_wrist'
  | 'right_forearm_wrist'
  | 'left_hip_glute'
  | 'right_hip_glute'
  | 'left_thigh'
  | 'right_thigh'
  | 'left_knee'
  | 'right_knee'
  | 'left_shin_calf'
  | 'right_shin_calf'
  | 'left_ankle_foot'
  | 'right_ankle_foot';

export interface BodyAnnotationRecord {
  id: string;
  patientId: string;
  sessionId?: string;
  annotationType?: 'initial' | 'session';
  painScore?: number;
  modelId: BodyModelId;
  viewOrientation: BodyViewOrientation;
  selectedAreas: BodyAnatomicalRegionId[];
  note: string;
  clinicianId: string;
  clinicianName: string;
  timestamp: string;
  date: string;
}

export interface DiscountPolicy {
  maxFixedDiscountEgp: number;
  maxPercentDiscount: number;
  requireReason: boolean;
  allowCashierDiscount: boolean;
}

export interface PrinterConfig {
  model: 'Xprinter XP-D200N';
  paperWidthMm: 80;
  connectionMode: 'browser-print' | 'usb-bridge-sim' | 'network-bridge-sim';
  endpointUrl?: string;
  autoOpenCashDrawer: boolean;
  autoCutPaper: boolean;
  lastTestedAt?: string;
}

export interface PaymentPermissionsPolicy {
  adminPaymentCollectorUserIds: string[];
}

export interface ClinicSettings {
  id: string;
  selectedBodyModelId: BodyModelId;
  activeCurrency?: CurrencyCode;
  enableLifestyleIntake?: boolean;
  discountPolicy?: DiscountPolicy;
  printerConfig?: PrinterConfig;
  paymentPermissions?: PaymentPermissionsPolicy;
  updatedAt: string;
  updatedBy: string;
}

export interface PaymentMethodConfig {
  id: string;
  code: string;
  nameEn: string;
  nameAr: string;
  isCash: boolean;
  isActive: boolean;
  isSystem?: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentAllocation {
  methodCode: string;
  methodNameEn: string;
  methodNameAr: string;
  isCash: boolean;
  amount: number;
  reference?: string;
}

export interface MedicalDocument {
  id: string;
  title: string;
  category:
    | 'Referral'
    | 'Imaging / X-Ray'
    | 'MRI Report'
    | 'Consent Form'
    | 'Discharge Summary'
    | 'InstaPay Refund Proof';
  uploadedAt: string;
  fileSize: string;
  notes: string;
  mimeType?: string;
  dataUrl?: string;
  invoiceId?: string;
  paymentTransactionId?: string;
}

export interface ClinicalProgressNote {
  id: string;
  date: string;
  author: string;
  noteType: 'Initial Assessment' | 'Session Note' | 'Progress Review';
  content: string;
  painScore?: number; // VAS 0-10
}

export interface StructuredMedicalHistory {
  chronicDiseases: string[];
  surgeries?: string;
  medications?: string;
  allergies?: string;
  familyHistory?: string;
  notes?: string;
}

export interface ChiefComplaintDetails {
  complaint: string;
  presentHistory?: string;
  onsetDate?: string;
  duration?: string;
  aggravatingFactors?: string;
  relievingFactors?: string;
  functionalLimitations?: string;
}

export interface LifestyleIntakeDetails {
  smokingStatus?: string;
  exerciseFrequency?: string;
  sleepQuality?: string;
  nutritionNotes?: string;
  hydration?: string;
}

export interface Patient {
  id: string;
  patientCode: string;
  name: string;
  firstName?: string;
  middleName?: string;
  lastName?: string;
  age: number;
  sex: 'F' | 'M' | 'X';
  heightCm?: number;
  phone: string;
  altPhone?: string;
  occupation?: string;
  maritalStatus?: string;
  dob: string;
  address: string;
  diagnosis: string;
  medicalHistory: string;
  structuredMedicalHistory?: StructuredMedicalHistory;
  chiefComplaint?: ChiefComplaintDetails;
  lifestyleIntake?: LifestyleIntakeDetails;
  initialAssessment: string;
  clinicalEvaluationSummary?: string;
  painBaselineVas?: number;
  treatingTherapistId?: string;
  referringDoctor?: string;
  precautions: string[];
  branch: ClinicLocation;
  registeredAt: string;
  documents: MedicalDocument[];
  clinicalNotes: ClinicalProgressNote[];
}

export interface WeightMeasurement {
  id: string;
  patientId: string;
  weightKg: number;
  recordedDate: string; // YYYY-MM-DD
  recordedAt: string; // ISO timestamp
  recordedByUserId: string;
  recordedByName: string;
  notes?: string;
  /** True when a newer audited correction supersedes this entry. */
  isSuperseded?: boolean;
  /** References the original entry ID when this record is an audited correction. */
  correctedFromId?: string;
  correctionReason?: string;
  correctedByUserId?: string;
  correctedByName?: string;
  correctedAt?: string;
}

export interface Therapist {
  id: string;
  name: string;
  credentials: string;
  specialty: string;
  role: string;
  branch: ClinicLocation;
  status: TherapistStatus;
  assignedRoom: string;
  avatarUrl?: string;
  initials: string;
}

export interface TreatmentPackage {
  id: string;
  name: string;
  sessionsIncluded: number;
  price: number;
  currency?: CurrencyCode;
  description: string;
}

export interface TreatmentPlan {
  id: string;
  patientId: string;
  therapistId: string;
  title: string;
  diagnosis: string;
  packageName: string;
  totalSessions: number;
  frequency?: string;
  goals: string;
  plannedInterventions?: string;
  currentVersion?: number;
  status: 'Active' | 'Completed';
  startDate: string;
}

export interface TreatmentPlanVersion {
  id: string;
  planId: string;
  patientId: string;
  version: number;
  title: string;
  diagnosis: string;
  packageName: string;
  totalSessions: number;
  frequency: string;
  goals: string;
  plannedInterventions: string;
  status: 'Active' | 'Completed';
  changeSummary: string;
  updatedBy: string;
  updatedAt: string;
}

export interface Appointment {
  id: string;
  patientId: string;
  therapistId: string;
  treatmentPlanId?: string;
  sessionId?: string;
  date: string; // YYYY-MM-DD
  startHour: number; // 9.5 = 09:30
  durationMinutes: number;
  visitType: VisitType;
  room: TreatmentRoom;
  status: AppointmentStatus;
  reason: string;
  isWalkIn?: boolean;
}

export type SessionProgressStatus = 'improved' | 'unchanged' | 'worsened';

export type SessionPatientTolerance = 'well_tolerated' | 'mild_discomfort' | 'moderate_difficulty' | 'poor_tolerance';

export interface SessionTreatmentEntry {
  id: string;
  procedure: string;
  exercise?: string;
  equipmentOrModality?: string;
  durationMinutes?: number;
  sets?: number;
  reps?: number;
  intensityOrResistance?: string;
  notes?: string;
}

export interface TreatmentSession {
  id: string;
  appointmentId: string;
  patientId: string;
  therapistId: string;
  treatmentPlanId?: string;
  sessionNumber?: number;
  date: string;
  startTime: string;
  endTime?: string;
  visitType: VisitType;
  room: TreatmentRoom;
  status: 'scheduled' | 'checked-in' | 'in-session' | 'completed';
  painScoreBefore: number; // VAS 0-10
  painScoreAfter?: number; // VAS 0-10
  // Section B — Initial Assessment (additive structured fields)
  currentComplaint?: string;
  initialObservations?: string;
  functionalLimitations?: string;
  // Section C — Treatment Provided (structured entries + legacy summary)
  treatmentEntries?: SessionTreatmentEntry[];
  treatmentDetails: string;
  therapistNotes: string;
  // Section D — Patient Response
  patientTolerance?: SessionPatientTolerance;
  patientProgress: string;
  progressStatus?: SessionProgressStatus;
  progressNote?: string;
  adverseResponse?: string;
  responseObservations?: string;
  // Section E — Plan
  homeExercises?: string;
  /** Local clinic date/time for the treating clinician's in-app exercise follow-up reminder. */
  exerciseFollowUpAt?: string;
  exerciseFollowUpCompleted?: boolean;
  followUpRecommendation: string;
  nextSessionPlan?: string;
  additionalRecommendations?: string;
  // Documentation lifecycle metadata
  documentationStatus?: 'draft' | 'finalized';
  documentedByUserId?: string;
  documentedBy?: string;
  documentedAt?: string;
  bodyAnnotations?: BodyAnnotationRecord[];
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  patientId: string;
  packageId?: string;
  sessionId?: string;
  description: string;
  currency?: CurrencyCode;
  subtotalAmount?: number;
  discountType?: 'fixed' | 'percent';
  discountValue?: number;
  discountAmount?: number;
  discountReason?: string;
  discountAppliedBy?: string;
  discountAppliedAt?: string;
  totalAmount: number;
  paidAmount: number;
  status: 'Paid' | 'Partial' | 'Unpaid' | 'Refunded';
  issuedDate: string;
}

export interface PaymentTransaction {
  id: string;
  receiptNumber: string;
  /** ISO timestamp when this transaction was committed by the server. */
  processedAt?: string;
  /** Receipt number of the original collection linked to a refund. */
  originalReceiptNumber?: string;
  /** Timestamp when the cash collection was handed over/deposited. */
  depositedAt?: string;
  depositHandoverId?: string;
  invoiceId: string;
  patientId: string;
  amount: number;
  currency?: CurrencyCode;
  method: PaymentMethod | string;
  allocations?: PaymentAllocation[];
  type: 'Payment' | 'Refund';
  date: string;
  timestamp: string;
  collectedByEmployeeId: string;
  notes: string;
  idempotencyKey?: string;
  reprintCount?: number;
  lastReprintedAt?: string;
  lastReprintedBy?: string;
  // Explicit Refund tracking (Part 2.1 & Part 7)
  refundChannel?: RefundChannel;
  originalPaymentMethod?: PaymentMethod | string;
  linkedPaymentId?: string;
  refundProofAttachmentId?: string;
  proofFileName?: string;
  authorizedByEmployeeId?: string;
  authorizedByName?: string;
  refundRequestId?: string;
  approvedByUserId?: string;
  approvedByName?: string;
  approvedAt?: string;
}

export type CollectionRequestStatus = 'pending' | 'fulfilled' | 'cancelled';

export interface CollectionRequest {
  id: string;
  sessionId: string;
  patientId: string;
  therapistId: string;
  amountDue: number;
  note: string;
  status: CollectionRequestStatus;
  requestedByUserId?: string;
  requestedByName: string;
  requestedAt: string;
  fulfilledByUserId?: string;
  fulfilledByName?: string;
  fulfilledAt?: string;
  linkedPaymentId?: string;
  cancelledByName?: string;
  cancelledAt?: string;
}

export interface ClinicEmployee {
  id: string;
  name: string;
  role: string;
}

export interface CashCustodyAccount {
  id: string;
  employeeId: string;
  employeeName: string;
  role: string;
  date: string;
  currency?: CurrencyCode;
  openingBalance: number;
  cashCollections: number;
  cashRefunds?: number;
  cashReceivedFromHandover?: number;
  cashDepositedToBank?: number;
  cashOtherOutflows?: number;
  cashHandedOver: number;
  actualCountedCash: number | null;
  status: 'Open' | 'Closed';
  closedAt?: string;
}

export interface CashHandover {
  id: string;
  fromEmployeeId: string;
  fromEmployeeName: string;
  toEmployeeId: string;
  toEmployeeName: string;
  currency?: CurrencyCode;
  amount: number;
  expectedAmount: number;
  actualAmount: number;
  variance: number;
  timestamp: string;
  date: string;
  notes: string;
}

export type FinancialApprovalStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'paid' | 'cancelled';

export type FinancialPaymentMethod = 'Cash' | 'InstaPay' | 'Card' | 'Bank Transfer' | 'Bank Deposit';

export interface FinancialEvidence {
  id: string;
  fileName: string;
  mimeType: string;
  dataUrl?: string;
  uploadedAt: string;
  uploadedByUserId: string;
  uploadedByName: string;
}

export interface PaymentSettlement {
  id: string;
  currency: CurrencyCode;
  method: 'InstaPay' | 'Card';
  sourceTransactionIds: string[];
  sourceAllocationRefs?: Array<{ transactionId: string; method: 'InstaPay' | 'Card'; amount: number }>;
  grossAmount: number;
  fees: number;
  netAmount: number;
  receivedAmount?: number;
  status: 'pending' | 'requested' | 'partially_settled' | 'settled' | 'discrepancy';
  requestedByUserId: string;
  requestedByName: string;
  requestedAt: string;
  recordedAt?: string;
  referenceNumber?: string;
  batchNumber?: string;
  settlementDate?: string;
  receivedByEmployeeId?: string;
  receivedByName?: string;
  receivedAt?: string;
  bankReference?: string;
  evidence: FinancialEvidence[];
  notes: string;
}

export interface RefundRequest {
  id: string;
  invoiceId: string;
  patientId: string;
  amount: number;
  currency: CurrencyCode;
  refundChannel: RefundChannel;
  linkedPaymentId?: string;
  notes: string;
  idempotencyKey: string;
  proofAttachment?: {
    id: string;
    fileName: string;
    mimeType: string;
    dataUrl: string;
    fileSize: string;
  };
  status: 'pending' | 'rejected' | 'processed';
  requestedByUserId: string;
  requestedByName: string;
  requestedByEmployeeId: string;
  requestedByRole: UserRole;
  requestedAt: string;
  reviewedByUserId?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  rejectionReason?: string;
  processedTransactionId?: string;
}

export interface FinancialMovement {
  id: string;
  movementType: 'expense' | 'withdrawal' | 'bank_deposit' | 'bank_transfer' | 'pos_settlement' | 'instapay_settlement';
  amount: number;
  currency: CurrencyCode;
  method: FinancialPaymentMethod;
  category: string;
  description: string;
  status: FinancialApprovalStatus;
  requestedByUserId: string;
  requestedByName: string;
  requestedAt: string;
  reviewedByUserId?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  rejectionReason?: string;
  paidAt?: string;
  paidByUserId?: string;
  paidByName?: string;
  recipientName?: string;
  referenceNumber?: string;
  custodyAccountId?: string;
  evidence: FinancialEvidence[];
  notes: string;
}

export interface PayrollRecord {
  id: string;
  employeeId: string;
  employeeName: string;
  periodStart: string;
  periodEnd: string;
  baseSalary: number;
  allowances: number;
  deductions: number;
  netPay: number;
  currency: CurrencyCode;
  status: FinancialApprovalStatus;
  preparedByUserId: string;
  preparedByName: string;
  preparedAt: string;
  approvedByUserId?: string;
  approvedByName?: string;
  approvedAt?: string;
  paidByUserId?: string;
  paidByName?: string;
  paidAt?: string;
  paymentMethod?: FinancialPaymentMethod;
  paymentReference?: string;
  evidence: FinancialEvidence[];
  notes: string;
}

export interface TreatmentRoomRecord {
  id: TreatmentRoom;
  name: string;
  specialty: string;
  location: ClinicLocation;
  isActive: boolean;
}

export interface MedicalAttachmentRecord extends MedicalDocument {
  patientId: string;
  encryptedDigest?: string;
  uploadedByEmployeeId?: string;
}

export type AuditEntityType =
  | 'patient'
  | 'appointment'
  | 'treatment_plan'
  | 'treatment_plan_version'
  | 'treatment_session'
  | 'weight_measurement'
  | 'medical_attachment'
  | 'body_annotation'
  | 'invoice'
  | 'payment'
  | 'payment_method'
  | 'receipt_reprint'
  | 'printer'
  | 'cash_custody'
  | 'cash_handover'
  | 'financial_movement'
  | 'payroll'
  | 'payment_settlement'
  | 'refund_request'
  | 'collection_request'
  | 'sync'
  | 'auth'
  | 'rbac'
  | 'role'
  | 'user'
  | 'settings'
  | 'backup'
  | 'technical_issue';

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  actorRole?: UserRole | 'system';
  deviceId: string;
  entityType: AuditEntityType;
  entityId: string;
  action:
    | 'create'
    | 'update'
    | 'delete'
    | 'status_change'
    | 'user_create'
    | 'role_change'
    | 'permission_change'
    | 'permission_grant'
    | 'permission_revoke'
    | 'password_change'
    | 'password_reset'
    | 'deactivate'
    | 'reactivate'
    | 'payment'
    | 'refund'
    | 'discount'
    | 'reprint'
    | 'printer_test'
    | 'handover'
    | 'close'
    | 'sync_resolve'
    | 'login'
    | 'logout'
    | 'access_denied'
    | 'backup_create'
    | 'backup_restore'
    | 'issue_status_change';
  summary: string;
  beforeValue?: string;
  afterValue?: string;
  result?: 'Success' | 'Failure';
  errorCode?: string;
}

export type SyncEntityType =
  | 'patient'
  | 'appointment'
  | 'treatment_plan'
  | 'treatment_plan_version'
  | 'treatment_session'
  | 'medical_attachment'
  | 'body_annotation'
  | 'invoice'
  | 'payment'
  | 'payment_method'
  | 'cash_custody'
  | 'cash_handover'
  | 'collection_request'
  | 'clinic_settings'
  | 'user';

export interface PatientRegistrationPayload {
  patient: Patient;
  initialBodyAnnotation?: {
    modelId: BodyModelId;
    viewOrientation: BodyViewOrientation;
    selectedAreas: BodyAnatomicalRegionId[];
    note: string;
    painScore?: number;
  };
  initialPlan?: {
    title: string;
    packageName: string;
    totalSessions: number;
    frequency: string;
    goals: string;
    plannedInterventions: string;
    startDate: string;
    therapistId: string;
  };
  walkInAppointment?: {
    therapistId: string;
    visitType: VisitType;
    room: TreatmentRoom;
    startHour: number;
    durationMinutes: number;
  };
}

export type SyncOperationType = 'create' | 'update' | 'status_change';

export type SyncOperationStatus =
  | 'pending'
  | 'syncing'
  | 'synced'
  | 'conflict'
  | 'blocked'
  | 'error';

export interface SyncConflictDetails {
  reason: string;
  conflictingAppointment?: Appointment;
  detectedAt: string;
}

export interface PendingSyncOperation {
  operationId: string;
  actorUserId?: string;
  idempotencyKey: string;
  entityType: SyncEntityType;
  entityId: string;
  operationType: SyncOperationType;
  payload: unknown;
  createdAt: string;
  status: SyncOperationStatus;
  retryCount: number;
  errorDetails?: string;
  conflict?: SyncConflictDetails;
  deviceId: string;
}

export type ConnectivityStatus =
  | 'online'
  | 'offline'
  | 'pending-sync'
  | 'sync-error';

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  employeeId?: string;
  therapistId?: string;
  title: string;
  initials: string;
  avatarUrl?: string;
  mustChangePassword?: boolean;
  permissions?: PermissionOverrides | null;
}

export interface AuthSession {
  sessionId: string;
  user: AuthUser;
  expiresAt: string;
}

export interface StaffUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  employeeId?: string;
  therapistId?: string;
  title: string;
  initials: string;
  avatarUrl?: string;
  isActive?: boolean;
  mustChangePassword?: boolean;
  permissions?: PermissionOverrides | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface StaffUserAccount extends StaffUser {
  isActive: boolean;
}

export interface BackupTableCounts {
  users: number;
  patients: number;
  appointments: number;
  invoices: number;
  payments: number;
}

export interface BackupRecord {
  id: string;
  filename: string;
  kind: 'manual' | 'auto' | 'pre-restore';
  createdAt: string;
  createdBy: string;
  sizeBytes: number;
  sha256: string;
  integrityOk: boolean;
  counts: BackupTableCounts;
}

export interface BackupVerificationResult {
  backupId: string;
  verifiedAt: string;
  integrityOk: boolean;
  hasRequiredTables: boolean;
  hasActiveOwner: boolean;
  sha256: string;
  counts: BackupTableCounts;
  error?: string;
}

export type TechnicalIssueCategory =
  | 'Runtime'
  | 'IndexedDB'
  | 'Encryption'
  | 'Sync'
  | 'API'
  | 'Financial'
  | 'Auth'
  | 'PWA'
  | '3D';

export type TechnicalIssueSeverity = 'Critical' | 'High' | 'Medium' | 'Low';

export type TechnicalIssueStatus = 'Open' | 'Investigating' | 'Resolved' | 'Closed';

export interface TechnicalIssue {
  id: string;
  timestamp: string;
  category: TechnicalIssueCategory;
  severity: TechnicalIssueSeverity;
  module: string;
  description: string;
  errorCode: string;
  status: TechnicalIssueStatus;
  assignee: string;
  resolutionNotes: string;
  resolutionTimestamp?: string;
  deviceId?: string;
}
