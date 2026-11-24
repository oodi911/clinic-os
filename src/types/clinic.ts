import type { PermissionOverrides } from '../utils/permissions';

/**
 * Operational appointment lifecycle.
 *
 * `confirmed` and `late` are explicit reception decisions; they are never
 * inferred from a colour. Time-based presentation (e.g. an unconfirmed or
 * confirmed appointment whose start time has passed) is derived by
 * `utils/appointmentStatus.ts` without rewriting stored records.
 */
export type AppointmentStatus =
  | 'scheduled'
  | 'confirmed'
  | 'late'
  | 'checked-in'
  | 'waiting'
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
  | 'sessions'
  | 'doctor-workspace'
  | 'cashier'
  | 'custody'
  | 'financials'
  | 'settings'
  | 'monitoring'
  | 'users'
  | 'audit';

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

export interface ClinicSettings {
  id: string;
  selectedBodyModelId: BodyModelId;
  activeCurrency?: CurrencyCode;
  enableLifestyleIntake?: boolean;
  discountPolicy?: DiscountPolicy;
  printerConfig?: PrinterConfig;
  paymentPermissions?: PaymentPermissionState;
  updatedAt: string;
  updatedBy: string;
}

/**
 * Explicit collection-rights grant. Owners and receptionists are implicit;
 * Admins are only permitted when their user id appears in this list.
 */
export interface PaymentPermissionState {
  adminPaymentCollectorUserIds: string[];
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

export interface TreatmentSession {
  id: string;
  appointmentId: string;
  patientId: string;
  therapistId: string;
  treatmentPlanId?: string;
  date: string;
  startTime: string;
  endTime?: string;
  visitType: VisitType;
  room: TreatmentRoom;
  status: 'scheduled' | 'checked-in' | 'in-session' | 'completed';
  painScoreBefore: number; // VAS 0-10
  painScoreAfter?: number; // VAS 0-10
  treatmentDetails: string;
  therapistNotes: string;
  patientProgress: string;
  progressStatus?: SessionProgressStatus;
  progressNote?: string;
  followUpRecommendation: string;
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
}

/**
 * A clinical-to-reception hand-off note. It is NOT a financial instrument:
 * it never creates an invoice, never counts as revenue, and cannot settle a payment.
 */
export type CollectionRequestStatus = 'pending' | 'fulfilled' | 'cancelled';

export interface CollectionRequest {
  id: string;
  sessionId: string;
  patientId: string;
  therapistId: string;
  amountDue: number;
  note: string;
  status: CollectionRequestStatus;
  requestedByName: string;
  requestedAt: string;
  deviceId?: string;
  resolvedByName?: string;
  resolvedAt?: string;
  linkedPaymentId?: string;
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
  | 'medical_attachment'
  | 'body_annotation'
  | 'invoice'
  | 'payment'
  | 'payment_method'
  | 'receipt_reprint'
  | 'printer'
  | 'cash_custody'
  | 'cash_handover'
  | 'collection_request'
  | 'sync'
  | 'auth'
  | 'rbac'
  | 'user'
  | 'role'
  | 'settings'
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
    | 'user_create'
    | 'role_change'
    | 'permission_grant'
    | 'permission_revoke'
    | 'permission_change'
    | 'password_change'
    | 'password_reset'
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
  | 'clinic_settings';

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
  | 'error'
  | 'blocked';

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
  /** Per-user overrides; role defaults are applied by utils/permissions.ts. */
  permissions?: PermissionOverrides | null;
  /** True only for newly created accounts still using their temporary password. */
  mustChangePassword?: boolean;
  passwordChangedAt?: string;
}

/** Safe administrative projection of a staff account — never includes a password hash. */
export interface StaffUser extends AuthUser {
  isCurrentOwner: boolean;
  mustChangePassword: boolean;
  permissions: PermissionOverrides | null;
}

export interface AuthSession {
  sessionId: string;
  user: AuthUser;
  expiresAt: string;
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
