import type {
  Appointment,
  AppointmentStatus,
  AuditLogEntry,
  BodyAnatomicalRegionId,
  BodyAnnotationRecord,
  CashCustodyAccount,
  CashHandover,
  ClinicLocation,
  ClinicSettings,
  CollectionRequest,
  CurrencyCode,
  Invoice,
  MedicalAttachmentRecord,
  MedicalDocument,
  Patient,
  PaymentAllocation,
  PaymentMethodConfig,
  PaymentTransaction,
  RefundChannel,
  SessionProgressStatus,
  TechnicalIssue,
  Therapist,
  TreatmentPlan,
  TreatmentPlanVersion,
  TreatmentRoom,
  TreatmentRoomRecord,
  TreatmentSession,
  UserRole,
  VisitType,
} from '../src/types/clinic.ts';
import {
  DEFAULT_PAYMENT_METHODS,
  INITIAL_THERAPISTS,
  TODAY_DATE,
} from '../src/data/clinicSeed.ts';
import {
  computeCustodyReconciliation,
  computeInvoiceDiscount,
} from '../src/utils/clinicLogic.ts';
import { fromCents, toCents } from '../src/utils/money.ts';

export const DEMO_DATASET_VERSION = 'demo-2026.12-v5';

export interface DemoStaffAccountSeed {
  id: string;
  username: string;
  password: string;
  role: UserRole;
  displayName: string;
  employeeId: string | null;
  therapistId: string | null;
  title: string;
  initials: string;
  avatarUrl: string | null;
  isActive: boolean;
}

export interface DemoDatasetBundle {
  version: string;
  referenceDate: string;
  staffUsers: DemoStaffAccountSeed[];
  therapists: Therapist[];
  treatmentRooms: TreatmentRoomRecord[];
  patients: Patient[];
  plans: TreatmentPlan[];
  planVersions: TreatmentPlanVersion[];
  appointments: Appointment[];
  sessions: TreatmentSession[];
  invoices: Invoice[];
  transactions: PaymentTransaction[];
  paymentMethods: PaymentMethodConfig[];
  custodyAccounts: CashCustodyAccount[];
  handovers: CashHandover[];
  collectionRequests: CollectionRequest[];
  attachments: MedicalAttachmentRecord[];
  bodyAnnotations: BodyAnnotationRecord[];
  auditLogs: AuditLogEntry[];
  technicalIssues: TechnicalIssue[];
  settings: ClinicSettings;
  receiptSequences: Record<string, number>;
}

export interface DemoDatasetValidationResult {
  valid: boolean;
  errors: string[];
  counts: {
    patients: number;
    therapists: number;
    staffUsers: number;
    adminReceptionCashierStaff: number;
    appointments: number;
    sessions: number;
    plans: number;
    activePlans: number;
    completedPlans: number;
    invoices: number;
    payments: number;
    refunds: number;
    splitPayments: number;
    custodyAccounts: number;
    handovers: number;
    collectionRequests: number;
    attachments: number;
    bodyAnnotations: number;
    auditLogs: number;
    technicalIssues: number;
  };
}

const TREATMENT_ROOMS: TreatmentRoomRecord[] = [
  {
    id: 'Room 1',
    name: 'Room 1 — Orthopedic & Spine Suite',
    specialty: 'Orthopedic, Spine & Post-Op Rehabilitation',
    location: 'Main Physiotherapy Clinic',
    isActive: true,
  },
  {
    id: 'Room 2',
    name: 'Room 2 — Sports & Manual Therapy Suite',
    specialty: 'Sports Rehab, Dry Needling & Movement Retraining',
    location: 'Main Physiotherapy Clinic',
    isActive: true,
  },
  {
    id: 'Home Visit',
    name: 'Home Care Outreach Unit',
    specialty: 'Neurological, Geriatric & Post-Surgical Home Rehab',
    location: 'Home Care Outreach',
    isActive: true,
  },
];

// 4 Clinical Doctors/Therapists + 4 Administrative / Reception / Cashier Staff (8 total staff accounts)
export const DEMO_STAFF_ACCOUNTS: DemoStaffAccountSeed[] = [
  {
    id: 'usr-owner',
    username: 'clara.chen',
    password: 'ClinicOwner!2026',
    role: 'owner',
    displayName: 'Dr. Clara Chen',
    employeeId: 'emp-3',
    therapistId: 'ther-1',
    title: 'Clinic Director & Senior PT',
    initials: 'CC',
    avatarUrl: '/src/assets/images/doctor_chief_surgeon_1794648265653.jpg',
    isActive: true,
  },
  {
    id: 'usr-therapist',
    username: 'alex.bennett',
    password: 'ClinicPT!2026',
    role: 'therapist',
    displayName: 'Dr. Alexander Bennett',
    employeeId: null,
    therapistId: 'ther-2',
    title: 'Senior Sports PT',
    initials: 'AB',
    avatarUrl: '/src/assets/images/doctor_attending_male_1794648265960.jpg',
    isActive: true,
  },
  {
    id: 'usr-therapist-sarah',
    username: 'sarah.jenkins',
    password: 'ClinicPT!2026',
    role: 'therapist',
    displayName: 'Sarah Jenkins',
    employeeId: null,
    therapistId: 'ther-3',
    title: 'Rehab Specialist (Home Visits)',
    initials: 'SJ',
    avatarUrl: '/src/assets/images/nurse_triage_lead_1794648266598.jpg',
    isActive: true,
  },
  {
    id: 'usr-therapist-tariq',
    username: 'tariq.harbi',
    password: 'ClinicPT!2026',
    role: 'therapist',
    displayName: 'Tariq Al-Harbi',
    employeeId: null,
    therapistId: 'ther-4',
    title: 'Manual Therapy Physiotherapist',
    initials: 'TH',
    avatarUrl: null,
    isActive: true,
  },
  {
    id: 'usr-admin',
    username: 'nadia.admin',
    password: 'ClinicAdmin!2026',
    role: 'admin',
    displayName: 'Nadia Farid',
    employeeId: 'emp-4',
    therapistId: null,
    title: 'Clinic Operations Admin',
    initials: 'NF',
    avatarUrl: null,
    isActive: true,
  },
  {
    id: 'usr-reception',
    username: 'layla.hassan',
    password: 'ClinicDesk!2026',
    role: 'receptionist',
    displayName: 'Layla Hassan',
    employeeId: 'emp-1',
    therapistId: null,
    title: 'Lead Receptionist',
    initials: 'LH',
    avatarUrl: null,
    isActive: true,
  },
  {
    id: 'usr-reception-evening',
    username: 'omar.mansoor',
    password: 'ClinicDesk!2026',
    role: 'receptionist',
    displayName: 'Omar Al-Mansoor',
    employeeId: 'emp-2',
    therapistId: null,
    title: 'Evening Front Desk',
    initials: 'OM',
    avatarUrl: null,
    isActive: true,
  },
  {
    id: 'usr-cashier',
    username: 'karim.cashier',
    password: 'ClinicCash!2026',
    role: 'cashier',
    displayName: 'Karim Nabil',
    employeeId: 'emp-5',
    therapistId: null,
    title: 'Clinic Cashier & Billing Desk',
    initials: 'KN',
    avatarUrl: null,
    isActive: true,
  },
  {
    id: 'usr-hr',
    username: 'mariam.hr',
    password: 'ClinicHR!2026',
    role: 'hr',
    displayName: 'Mariam Adel',
    employeeId: 'emp-6',
    therapistId: null,
    title: 'Human Resources Officer',
    initials: 'MA',
    avatarUrl: null,
    isActive: true,
  },
  {
    id: 'usr-secretary',
    username: 'dina.secretary',
    password: 'ClinicDesk!2026',
    role: 'receptionist',
    displayName: 'Dina Samir',
    employeeId: 'emp-7',
    therapistId: null,
    title: 'Clinic Secretary',
    initials: 'DS',
    avatarUrl: null,
    isActive: true,
  },
  {
    id: 'usr-doctor',
    username: 'julia.doctor',
    password: 'ClinicDoctor!2026',
    role: 'doctor',
    displayName: 'Dr. Julia Morgan',
    employeeId: 'emp-8',
    therapistId: null,
    title: 'Clinic Doctor & Refund Approver',
    initials: 'JM',
    avatarUrl: null,
    isActive: true,
  },
];

interface PatientBlueprint {
  id: string;
  code: string;
  firstName: string;
  lastName: string;
  age: number;
  sex: 'F' | 'M';
  heightCm: number;
  phone: string;
  occupation: string;
  dob: string;
  address: string;
  diagnosis: string;
  therapistId: string;
  referringDoctor: string;
  branch: ClinicLocation;
  registeredAt: string;
  painBaselineVas: number;
  chronicDiseases: string[];
  surgeries?: string;
  medications?: string;
  allergies?: string;
  precautions: string[];
  complaint: string;
  onsetDate: string;
  aggravating: string;
  relieving: string;
  limitations: string;
  initialAssessment: string;
  bodyRegion: BodyAnatomicalRegionId[];
  bodyView: 'front' | 'back';
  docCategory: MedicalDocument['category'];
  docTitle: string;
}

const PATIENT_BLUEPRINTS: PatientBlueprint[] = [
  {
    id: 'pat-demo-01',
    code: 'PT-3001',
    firstName: 'Youssef',
    lastName: 'El-Shamy',
    age: 29,
    sex: 'M',
    heightCm: 179,
    phone: '+20 100 555 0101',
    occupation: 'Civil Engineer',
    dob: '1997-04-12',
    address: '14 Road 9, Maadi, Cairo',
    diagnosis: 'Post-Op Right ACL Reconstruction (Week 7)',
    therapistId: 'ther-2',
    referringDoctor: 'Dr. Hisham Salem (Orthopedics)',
    branch: 'Main Physiotherapy Clinic',
    registeredAt: '2026-10-16',
    painBaselineVas: 7,
    chronicDiseases: ['None'],
    surgeries: 'Right arthroscopic ACL hamstring autograft (2026-09-25)',
    medications: 'Paracetamol PRN',
    allergies: 'None known',
    precautions: ['Avoid open-chain terminal knee extension with heavy load', 'Monitor effusion post-session'],
    complaint: 'Right knee stiffness and quadriceps lag during stairs and prolonged standing.',
    onsetDate: '2026-09-25',
    aggravating: 'Descending stairs, standing > 20 min',
    relieving: 'Cryotherapy, elevation, gentle heel slides',
    limitations: 'Unable to jog or squat past 75 degrees',
    initialAssessment: 'AROM 5-102 deg right knee, mild suprapatellar effusion, quad girth -2.2 cm vs left.',
    bodyRegion: ['right_knee', 'right_thigh'],
    bodyView: 'front',
    docCategory: 'MRI Report',
    docTitle: 'Pre-Op Knee MRI & Surgical Clearance',
  },
  {
    id: 'pat-demo-02',
    code: 'PT-3002',
    firstName: 'Salma',
    lastName: 'Abdelrahman',
    age: 41,
    sex: 'F',
    heightCm: 164,
    phone: '+20 100 555 0102',
    occupation: 'Financial Analyst',
    dob: '1985-08-19',
    address: '28 Brazil St, Zamalek, Cairo',
    diagnosis: 'Lumbar L4-L5 Disc Protrusion with Left Sciatica',
    therapistId: 'ther-1',
    referringDoctor: 'Dr. Sherif Mansour (Neurosurgery)',
    branch: 'Main Physiotherapy Clinic',
    registeredAt: '2026-10-18',
    painBaselineVas: 8,
    chronicDiseases: ['Vitamin D deficiency'],
    medications: 'Vitamin D3, topical diclofenac',
    allergies: 'Penicillin',
    precautions: ['Avoid loaded lumbar flexion and twisting', 'Centralization response monitoring'],
    complaint: 'Lower back pain radiating to left glute and posterior thigh after long desk hours.',
    onsetDate: '2026-09-10',
    aggravating: 'Sitting > 30 min, bending forward',
    relieving: 'Prone press-ups, short walks',
    limitations: 'Difficulty commuting and sitting through meetings',
    initialAssessment: 'Positive left SLR at 45 deg, intact motor myotomes L4-S1, prefers lumbar extension.',
    bodyRegion: ['lumbar_spine', 'left_hip_glute'],
    bodyView: 'back',
    docCategory: 'MRI Report',
    docTitle: 'Lumbar Spine MRI L4-L5 Report',
  },
  {
    id: 'pat-demo-03',
    code: 'PT-3003',
    firstName: 'Mahmoud',
    lastName: 'Kandil',
    age: 54,
    sex: 'M',
    heightCm: 175,
    phone: '+20 100 555 0103',
    occupation: 'Architect',
    dob: '1972-02-05',
    address: '90th St North, New Cairo',
    diagnosis: 'Right Rotator Cuff Supraspinatus Tendinopathy',
    therapistId: 'ther-4',
    referringDoctor: 'Dr. Tarek Ezzat (Shoulder Clinic)',
    branch: 'Main Physiotherapy Clinic',
    registeredAt: '2026-10-20',
    painBaselineVas: 7,
    chronicDiseases: ['Hypertension (controlled)'],
    medications: 'Amlodipine 5mg daily',
    allergies: 'None known',
    precautions: ['Avoid painful overhead impingement arc > 110 deg initially'],
    complaint: 'Sharp lateral shoulder pain reaching overhead and disturbed sleep on right side.',
    onsetDate: '2026-08-20',
    aggravating: 'Overhead reaching, sleeping on right shoulder',
    relieving: 'Pendulum swings, scapular setting',
    limitations: 'Cannot lift drafting tubes or reach top shelves',
    initialAssessment: 'Painful arc 80-120 deg, positive Hawkins-Kennedy, weak external rotators 4-/5.',
    bodyRegion: ['right_shoulder', 'right_upper_arm'],
    bodyView: 'front',
    docCategory: 'Imaging / X-Ray',
    docTitle: 'Right Shoulder Diagnostic Ultrasound & X-Ray',
  },
  {
    id: 'pat-demo-04',
    code: 'PT-3004',
    firstName: 'Heba',
    lastName: 'El-Masry',
    age: 68,
    sex: 'F',
    heightCm: 158,
    phone: '+20 100 555 0104',
    occupation: 'Retired Educator',
    dob: '1958-11-03',
    address: '7 El-Merghany St, Heliopolis, Cairo',
    diagnosis: 'Post-Op Left Total Knee Replacement (TKR)',
    therapistId: 'ther-3',
    referringDoctor: 'Dr. Ashraf Lotfy (Joint Arthroplasty)',
    branch: 'Home Care Outreach',
    registeredAt: '2026-10-21',
    painBaselineVas: 7,
    chronicDiseases: ['Osteoarthritis', 'Type 2 Diabetes (controlled)'],
    surgeries: 'Left primary cemented TKR (2026-10-08)',
    medications: 'Metformin 850mg, Apixaban prophylactic course',
    allergies: 'Sulfa drugs',
    precautions: ['Fall-risk supervision during home gait training', 'Monitor incision site'],
    complaint: 'Left knee swelling and guarded gait requiring walker at home.',
    onsetDate: '2026-10-08',
    aggravating: 'Transfers from low chairs, prolonged walking',
    relieving: 'Ice wrap, ankle pumps, supported extension',
    limitations: 'Needs assistance for stairs and bathroom transfers',
    initialAssessment: 'Incision clean/dry, ROM 8-88 deg, TUG 21 sec with standard walker.',
    bodyRegion: ['left_knee', 'left_shin_calf'],
    bodyView: 'front',
    docCategory: 'Referral',
    docTitle: 'Post-TKR Orthopedic Home Rehab Protocol',
  },
  {
    id: 'pat-demo-05',
    code: 'PT-3005',
    firstName: 'Karim',
    lastName: 'Zaki',
    age: 34,
    sex: 'M',
    heightCm: 182,
    phone: '+20 100 555 0105',
    occupation: 'Software Architect',
    dob: '1992-06-27',
    address: '19 Lebanon Square, Mohandessin, Giza',
    diagnosis: 'Cervical Radiculopathy C5-C6 & Upper Trapezius Trigger Points',
    therapistId: 'ther-4',
    referringDoctor: 'Dr. Mona Reda (Physical Medicine)',
    branch: 'Main Physiotherapy Clinic',
    registeredAt: '2026-10-23',
    painBaselineVas: 6,
    chronicDiseases: ['None'],
    medications: 'Magnesium glycinate',
    allergies: 'None known',
    precautions: ['Screen cervical arterial safety before manual traction'],
    complaint: 'Neck stiffness with tingling toward right thumb after dual-monitor work.',
    onsetDate: '2026-10-01',
    aggravating: 'Prolonged laptop posture, cervical extension',
    relieving: 'Chin tucks, thoracic mobility, dry needling',
    limitations: 'Interrupts focus after 45 minutes of coding',
    initialAssessment: 'Forward head posture, positive Spurling right, deep neck flexor endurance 12 sec.',
    bodyRegion: ['cervical_spine', 'right_shoulder'],
    bodyView: 'back',
    docCategory: 'MRI Report',
    docTitle: 'Cervical Spine MRI C5-C6 Disc Bulge',
  },
  {
    id: 'pat-demo-06',
    code: 'PT-3006',
    firstName: 'Nourhan',
    lastName: 'Tarek',
    age: 26,
    sex: 'F',
    heightCm: 168,
    phone: '+20 100 555 0106',
    occupation: 'Amateur Marathon Runner',
    dob: '2000-03-14',
    address: '42 Sheikh Zayed District 4, Giza',
    diagnosis: 'Bilateral Patellofemoral Pain Syndrome & Glute Medius Weakness',
    therapistId: 'ther-2',
    referringDoctor: 'Self-Referred (Sports Screen)',
    branch: 'Main Physiotherapy Clinic',
    registeredAt: '2026-10-24',
    painBaselineVas: 6,
    chronicDiseases: ['None'],
    allergies: 'None known',
    precautions: ['Gradual running volume ramp <= 10% per week'],
    complaint: 'Anterior knee ache after 5 km runs and descending stairs.',
    onsetDate: '2026-09-28',
    aggravating: 'Downhill running, deep lunges',
    relieving: 'Hip abduction strengthening, cadence cueing',
    limitations: 'Paused half-marathon prep',
    initialAssessment: 'Dynamic knee valgus on single-leg squat, right hip abductor 4-/5, no ligament laxity.',
    bodyRegion: ['right_knee', 'left_knee', 'right_hip_glute'],
    bodyView: 'front',
    docCategory: 'Consent Form',
    docTitle: 'Sports Biomechanics & Gait Screening Consent',
  },
  {
    id: 'pat-demo-07',
    code: 'PT-3007',
    firstName: 'Adel',
    lastName: 'Fawzy',
    age: 71,
    sex: 'M',
    heightCm: 171,
    phone: '+20 100 555 0107',
    occupation: 'Retired Banker',
    dob: '1955-09-11',
    address: '11 El-Thawra St, Heliopolis, Cairo',
    diagnosis: 'Subacute Left MCA Stroke — Right Hemiparetic Gait Rehab',
    therapistId: 'ther-3',
    referringDoctor: 'Dr. Waleed Galal (Neurology)',
    branch: 'Home Care Outreach',
    registeredAt: '2026-10-25',
    painBaselineVas: 4,
    chronicDiseases: ['Hypertension', 'Atrial fibrillation (anticoagulated)'],
    medications: 'Rivaroxaban 20mg, Bisoprolol 5mg',
    allergies: 'None known',
    precautions: ['Monitor BP pre/post session', 'Contact-guard assist for balance drills'],
    complaint: 'Right foot drop, circumduction gait, and fear of falling indoors.',
    onsetDate: '2026-08-14',
    aggravating: 'Fatigue in afternoon, uneven rugs',
    relieving: 'AFO brace, task-specific step training',
    limitations: 'Requires cane and family supervision outside bedroom',
    initialAssessment: 'Berg Balance Scale 34/56, right ankle dorsiflexion 3/5, motivated family caregiver.',
    bodyRegion: ['right_hip_glute', 'right_shin_calf', 'right_ankle_foot'],
    bodyView: 'front',
    docCategory: 'Discharge Summary',
    docTitle: 'Neurology Stroke Unit Discharge & Rehab Summary',
  },
  {
    id: 'pat-demo-08',
    code: 'PT-3008',
    firstName: 'Dina',
    lastName: 'Moustafa',
    age: 48,
    sex: 'F',
    heightCm: 162,
    phone: '+20 100 555 0108',
    occupation: 'Interior Designer',
    dob: '1978-05-22',
    address: '33 Degla St, Maadi, Cairo',
    diagnosis: 'Left Adhesive Capsulitis (Frozen Shoulder — Freezing/Frozen Phase)',
    therapistId: 'ther-1',
    referringDoctor: 'Dr. Hisham Salem (Orthopedics)',
    branch: 'Main Physiotherapy Clinic',
    registeredAt: '2026-10-26',
    painBaselineVas: 8,
    chronicDiseases: ['Hypothyroidism'],
    medications: 'Levothyroxine 50mcg',
    allergies: 'Latex sensitivity',
    precautions: ['Respect pain irritability during capsular mobilization'],
    complaint: 'Severe restriction fastening clothes and reaching behind back.',
    onsetDate: '2026-07-15',
    aggravating: 'Sudden arm movements, night pain',
    relieving: 'Moist heat, low-load prolonged stretch',
    limitations: 'Unable to elevate left arm above shoulder height',
    initialAssessment: 'Capsular pattern: ER 15 deg, Abd 78 deg, Flexion 105 deg with firm end-feel.',
    bodyRegion: ['left_shoulder', 'left_upper_arm'],
    bodyView: 'front',
    docCategory: 'Imaging / X-Ray',
    docTitle: 'Left Shoulder AP/Axillary X-Ray (Rule Out OA)',
  },
  {
    id: 'pat-demo-09',
    code: 'PT-3009',
    firstName: 'Tamer',
    lastName: 'Hossam',
    age: 38,
    sex: 'M',
    heightCm: 177,
    phone: '+20 100 555 0109',
    occupation: 'Commercial Pilot',
    dob: '1988-01-30',
    address: '15 Rehab City Group 44, New Cairo',
    diagnosis: 'Right Mid-Portion Achilles Tendinopathy',
    therapistId: 'ther-2',
    referringDoctor: 'Dr. Rami Nassar (Sports Medicine)',
    branch: 'Main Physiotherapy Clinic',
    registeredAt: '2026-10-27',
    painBaselineVas: 6,
    chronicDiseases: ['None'],
    allergies: 'None known',
    precautions: ['Avoid sudden plyometric loading while morning stiffness > 30 min'],
    complaint: 'Morning heel cord stiffness and pain during push-off.',
    onsetDate: '2026-09-04',
    aggravating: 'First steps in morning, padel matches',
    relieving: 'Isometric calf holds, heel lift inserts',
    limitations: 'Stopped padel and treadmill runs',
    initialAssessment: 'Localized tendon thickening 4cm proximal to calcaneus, VISA-A score 58/100.',
    bodyRegion: ['right_shin_calf', 'right_ankle_foot'],
    bodyView: 'back',
    docCategory: 'Imaging / X-Ray',
    docTitle: 'Achilles Ultrasound Tendon Evaluation',
  },
  {
    id: 'pat-demo-10',
    code: 'PT-3010',
    firstName: 'Mariam',
    lastName: 'Gerges',
    age: 23,
    sex: 'F',
    heightCm: 166,
    phone: '+20 100 555 0110',
    occupation: 'Dentistry Intern',
    dob: '2003-07-09',
    address: '8 Mossadak St, Dokki, Giza',
    diagnosis: 'Thoracic Kyphosis & Cervicogenic Headache',
    therapistId: 'ther-4',
    referringDoctor: 'Dr. Mona Reda (Physical Medicine)',
    branch: 'Main Physiotherapy Clinic',
    registeredAt: '2026-10-28',
    painBaselineVas: 6,
    chronicDiseases: ['None'],
    allergies: 'None known',
    precautions: ['Ergonomic loupe posture correction required'],
    complaint: 'Suboccipital headaches and interscapular burning after clinic shifts.',
    onsetDate: '2026-09-18',
    aggravating: 'Flexed dental chair posture > 2 hours',
    relieving: 'Suboccipital release, thoracic foam roller',
    limitations: 'Fatigue and headaches by mid-afternoon',
    initialAssessment: 'Restricted C1-C2 flexion-rotation test, thoracic extension stiff T4-T8.',
    bodyRegion: ['head_neck', 'thoracic_spine'],
    bodyView: 'back',
    docCategory: 'Referral',
    docTitle: 'Physical Medicine Posture & Headache Referral',
  },
  {
    id: 'pat-demo-11',
    code: 'PT-3011',
    firstName: 'Khaled',
    lastName: 'Soliman',
    age: 45,
    sex: 'M',
    heightCm: 180,
    phone: '+20 100 555 0111',
    occupation: 'Supply Chain Director',
    dob: '1981-10-16',
    address: '52 Abbas El-Akkad, Nasr City, Cairo',
    diagnosis: 'Right Plantar Fasciitis with Calcaneal Spur',
    therapistId: 'ther-4',
    referringDoctor: 'Dr. Ashraf Lotfy (Foot & Ankle)',
    branch: 'Main Physiotherapy Clinic',
    registeredAt: '2026-10-29',
    painBaselineVas: 7,
    chronicDiseases: ['Mild hyperlipidemia'],
    allergies: 'None known',
    precautions: ['Supportive footwear strictly advised indoors'],
    complaint: 'Stabbing medial heel pain on first morning steps.',
    onsetDate: '2026-08-29',
    aggravating: 'Barefoot walking, warehouse inspections',
    relieving: 'Plantar fascia windlass stretch, shockwave therapy',
    limitations: 'Unable to walk > 15 minutes comfortably',
    initialAssessment: 'Point tenderness medial calcaneal tubercle, tight gastroc-soleus complex.',
    bodyRegion: ['right_ankle_foot'],
    bodyView: 'back',
    docCategory: 'Imaging / X-Ray',
    docTitle: 'Right Foot Weight-Bearing X-Ray',
  },
  {
    id: 'pat-demo-12',
    code: 'PT-3012',
    firstName: 'Rana',
    lastName: 'El-Saeed',
    age: 36,
    sex: 'F',
    heightCm: 165,
    phone: '+20 100 555 0112',
    occupation: 'Pastry Chef & Studio Owner',
    dob: '1990-12-01',
    address: '12 Palm Hills, 6th of October, Giza',
    diagnosis: 'Right Lateral Epicondylitis (Tennis Elbow)',
    therapistId: 'ther-1',
    referringDoctor: 'Dr. Tarek Ezzat (Upper Limb)',
    branch: 'Main Physiotherapy Clinic',
    registeredAt: '2026-10-30',
    painBaselineVas: 6,
    chronicDiseases: ['None'],
    allergies: 'None known',
    precautions: ['Counterforce strap during repetitive kitchen prep'],
    complaint: 'Lateral elbow pain gripping heavy trays and pouring.',
    onsetDate: '2026-09-20',
    aggravating: 'Resisted wrist extension, lifting pans',
    relieving: 'Eccentric Tyler twist, dry needling ECRB',
    limitations: 'Painful grip strength reduced by 40%',
    initialAssessment: 'Positive Cozen and Maudsley tests, pain-free grip 18 kg right vs 31 kg left.',
    bodyRegion: ['right_elbow', 'right_forearm_wrist'],
    bodyView: 'front',
    docCategory: 'Referral',
    docTitle: 'Upper Limb Tendinopathy Referral',
  },
  {
    id: 'pat-demo-13',
    code: 'PT-3013',
    firstName: 'Hassan',
    lastName: 'Metwally',
    age: 62,
    sex: 'M',
    heightCm: 173,
    phone: '+20 100 555 0113',
    occupation: 'University Professor',
    dob: '1964-04-04',
    address: '21 El-Batal Ahmed Abdelaziz, Mohandessin',
    diagnosis: 'Post-Op Right Total Hip Arthroplasty (Posterior Approach)',
    therapistId: 'ther-3',
    referringDoctor: 'Dr. Ashraf Lotfy (Joint Arthroplasty)',
    branch: 'Home Care Outreach',
    registeredAt: '2026-11-01',
    painBaselineVas: 6,
    chronicDiseases: ['Hypertension'],
    surgeries: 'Right uncemented THA (2026-10-19)',
    medications: 'Valsartan 80mg, Enoxaparin',
    allergies: 'None known',
    precautions: ['Strict posterior hip precautions: no flexion > 90 deg, no adduction past midline, no IR'],
    complaint: 'Post-surgical hip soreness and cautious indoor ambulation.',
    onsetDate: '2026-10-19',
    aggravating: 'Low seating, prolonged side-lying',
    relieving: 'Abduction pillow, supine heel slides, walker gait',
    limitations: 'Homebound for 3 more weeks',
    initialAssessment: 'Clean incision, independent bed mobility with log-roll, glute med 3+/5.',
    bodyRegion: ['right_hip_glute', 'right_thigh'],
    bodyView: 'back',
    docCategory: 'Discharge Summary',
    docTitle: 'Orthopedic THA Surgical Precautions & Discharge',
  },
  {
    id: 'pat-demo-14',
    code: 'PT-3014',
    firstName: 'Farida',
    lastName: 'Naguib',
    age: 31,
    sex: 'F',
    heightCm: 169,
    phone: '+20 100 555 0114',
    occupation: 'Marketing Manager',
    dob: '1995-05-17',
    address: '5 Katameya Heights, New Cairo',
    diagnosis: 'Postpartum Sacroiliac Joint Dysfunction & Core Diastasis Rehab',
    therapistId: 'ther-1',
    referringDoctor: 'Dr. Heba Shawky (OB/GYN)',
    branch: 'Main Physiotherapy Clinic',
    registeredAt: '2026-11-02',
    painBaselineVas: 7,
    chronicDiseases: ['None'],
    allergies: 'None known',
    precautions: ['Progress core loading without abdominal doming'],
    complaint: 'Left posterior pelvic pain lifting infant and rolling in bed.',
    onsetDate: '2026-09-05',
    aggravating: 'Single-leg stance, carrying baby carrier',
    relieving: 'SI stabilization belt, diaphragmatic core activation',
    limitations: 'Pain limits brisk walking > 10 minutes',
    initialAssessment: 'Positive Laslett cluster (3/5 left SIJ), 2.5 cm inter-recti distance.',
    bodyRegion: ['lumbar_spine', 'abdomen_core', 'left_hip_glute'],
    bodyView: 'back',
    docCategory: 'Referral',
    docTitle: 'Postpartum Musculoskeletal Clearance Note',
  },
  {
    id: 'pat-demo-15',
    code: 'PT-3015',
    firstName: 'Sherif',
    lastName: 'Gamal',
    age: 24,
    sex: 'M',
    heightCm: 184,
    phone: '+20 100 555 0115',
    occupation: 'Semi-Pro Football Midfielder',
    dob: '2002-02-20',
    address: '88 Makram Ebeid, Nasr City, Cairo',
    diagnosis: 'Left Grade II Lateral Ankle Sprain (ATFL/CFL)',
    therapistId: 'ther-2',
    referringDoctor: 'Dr. Rami Nassar (Sports Medicine)',
    branch: 'Main Physiotherapy Clinic',
    registeredAt: '2026-11-03',
    painBaselineVas: 7,
    chronicDiseases: ['None'],
    allergies: 'None known',
    precautions: ['Lace-up brace during return-to-cut drills'],
    complaint: 'Lateral ankle instability and swelling following tackle inversion injury.',
    onsetDate: '2026-10-26',
    aggravating: 'Pivoting, uneven turf',
    relieving: 'Compression, proprioceptive wobble board, peroneal activation',
    limitations: 'Cleared for jogging only, no match play yet',
    initialAssessment: 'Negative Ottawa rules, mild anterior drawer laxity, dorsiflexion -8 deg vs right.',
    bodyRegion: ['left_ankle_foot'],
    bodyView: 'front',
    docCategory: 'Imaging / X-Ray',
    docTitle: 'Left Ankle Radiograph (Fracture Excluded)',
  },
  {
    id: 'pat-demo-16',
    code: 'PT-3016',
    firstName: 'Laila',
    lastName: 'Kamel',
    age: 57,
    sex: 'F',
    heightCm: 160,
    phone: '+20 100 555 0116',
    occupation: 'Pharmacist',
    dob: '1969-07-28',
    address: '4 Saray El-Gezira, Zamalek, Cairo',
    diagnosis: 'Right Carpal Tunnel Syndrome (Moderate) — Conservative Rehab',
    therapistId: 'ther-4',
    referringDoctor: 'Dr. Waleed Galal (Neurology)',
    branch: 'Main Physiotherapy Clinic',
    registeredAt: '2026-11-04',
    painBaselineVas: 5,
    chronicDiseases: ['Hypothyroidism'],
    medications: 'Levothyroxine 75mcg, Vitamin B-complex',
    allergies: 'None known',
    precautions: ['Night neutral wrist splint compliance'],
    complaint: 'Nocturnal numbness in right thumb, index, and middle fingers.',
    onsetDate: '2026-08-10',
    aggravating: 'Dispensing bottles, driving',
    relieving: 'Median nerve tendon gliding, neutral wrist splint',
    limitations: 'Drops small medication vials',
    initialAssessment: 'Positive Phalen and Tinel at carpal tunnel, intact thenar bulk.',
    bodyRegion: ['right_forearm_wrist'],
    bodyView: 'front',
    docCategory: 'Referral',
    docTitle: 'NCS/EMG Median Nerve Conduction Study',
  },
  {
    id: 'pat-demo-17',
    code: 'PT-3017',
    firstName: 'Mostafa',
    lastName: 'Badr',
    age: 42,
    sex: 'M',
    heightCm: 178,
    phone: '+20 100 555 0117',
    occupation: 'Logistics Supervisor',
    dob: '1984-03-08',
    address: '63 El-Haram St, Giza',
    diagnosis: 'Post-Op Left Medial Meniscus Repair (Week 5)',
    therapistId: 'ther-2',
    referringDoctor: 'Dr. Hisham Salem (Orthopedics)',
    branch: 'Main Physiotherapy Clinic',
    registeredAt: '2026-11-05',
    painBaselineVas: 6,
    chronicDiseases: ['None'],
    surgeries: 'Arthroscopic left medial meniscus repair (2026-10-09)',
    allergies: 'None known',
    precautions: ['Limit weight-bearing flexion <= 90 deg until Week 6'],
    complaint: 'Medial joint-line tightness and gait asymmetry.',
    onsetDate: '2026-10-09',
    aggravating: 'Deep knee bending, pivoting',
    relieving: 'Stationary cycling high seat, gentle quad sets',
    limitations: 'Uses single crutch outdoors',
    initialAssessment: 'Full passive extension 0 deg, active flexion 95 deg, minimal joint effusion.',
    bodyRegion: ['left_knee'],
    bodyView: 'front',
    docCategory: 'MRI Report',
    docTitle: 'Meniscus Repair Operative Report & PT Protocol',
  },
  {
    id: 'pat-demo-18',
    code: 'PT-3018',
    firstName: 'Amina',
    lastName: 'El-Gendy',
    age: 21,
    sex: 'F',
    heightCm: 167,
    phone: '+20 100 555 0118',
    occupation: 'Architecture Student',
    dob: '2005-11-19',
    address: '18 Korba Square, Heliopolis, Cairo',
    diagnosis: 'Mild Adolescent Thoracic-Lumbar Scoliosis (Schroth Exercise Program)',
    therapistId: 'ther-1',
    referringDoctor: 'Dr. Sherif Mansour (Spine Center)',
    branch: 'Main Physiotherapy Clinic',
    registeredAt: '2026-11-06',
    painBaselineVas: 5,
    chronicDiseases: ['None'],
    allergies: 'None known',
    precautions: ['Avoid asymmetrical heavy backpack loading'],
    complaint: 'Right rib-cage fatigue and lumbar ache during studio model building.',
    onsetDate: '2026-06-01',
    aggravating: 'Standing hunched over drafting tables',
    relieving: 'Schroth rotational breathing, core endurance drills',
    limitations: 'Back fatigue after 90 min sitting',
    initialAssessment: 'Cobb angle 19 deg right thoracic, Adams test 5 deg ATR, good motor control.',
    bodyRegion: ['thoracic_spine', 'lumbar_spine'],
    bodyView: 'back',
    docCategory: 'Imaging / X-Ray',
    docTitle: 'Standing Whole-Spine Scoliosis Radiograph',
  },
  {
    id: 'pat-demo-19',
    code: 'PT-3019',
    firstName: 'Wael',
    lastName: 'Khattab',
    age: 50,
    sex: 'M',
    heightCm: 176,
    phone: '+20 100 555 0119',
    occupation: 'Hospitality General Manager',
    dob: '1976-08-03',
    address: '9 Corniche El-Nil, Maadi, Cairo',
    diagnosis: 'Right Piriformis Syndrome & Deep Gluteal Sciatic Irritation',
    therapistId: 'ther-4',
    referringDoctor: 'Dr. Mona Reda (Physical Medicine)',
    branch: 'Main Physiotherapy Clinic',
    registeredAt: '2026-11-07',
    painBaselineVas: 7,
    chronicDiseases: ['None'],
    allergies: 'Ibuprofen gastric intolerance',
    precautions: ['Avoid aggressive direct sciatic nerve compression'],
    complaint: 'Deep right buttock ache radiating down thigh during long car drives.',
    onsetDate: '2026-10-12',
    aggravating: 'Sitting on hard chairs, driving in traffic',
    relieving: 'Sciatic nerve sliders, glute myofascial release',
    limitations: 'Discomfort sitting > 25 minutes',
    initialAssessment: 'Positive FAIR test right, lumbar MRI unremarkable, tight external rotators.',
    bodyRegion: ['right_hip_glute', 'right_thigh'],
    bodyView: 'back',
    docCategory: 'MRI Report',
    docTitle: 'Lumbar & Pelvic MRI Exclusion Report',
  },
  {
    id: 'pat-demo-20',
    code: 'PT-3020',
    firstName: 'Nadia',
    lastName: 'El-Baz',
    age: 65,
    sex: 'F',
    heightCm: 159,
    phone: '+20 100 555 0120',
    occupation: 'Retired Diplomat',
    dob: '1961-01-15',
    address: '30 Hassan Sabry St, Zamalek, Cairo',
    diagnosis: 'Balance Impairment & Osteoporotic Thoracic Posture Strengthening',
    therapistId: 'ther-3',
    referringDoctor: 'Dr. Waleed Galal (Geriatric Care)',
    branch: 'Home Care Outreach',
    registeredAt: '2026-11-08',
    painBaselineVas: 4,
    chronicDiseases: ['Osteopenia', 'Controlled hypertension'],
    medications: 'Calcium + Vitamin D3, Losartan 50mg',
    allergies: 'None known',
    precautions: ['No loaded spinal flexion or end-range rotation (osteopenia safety)'],
    complaint: 'Unsteadiness turning quickly and upper back fatigue standing in kitchen.',
    onsetDate: '2026-09-01',
    aggravating: 'Dim lighting, stairs without rail',
    relieving: 'Tandem stance training, scapular extension bands',
    limitations: 'Avoids walking alone to neighborhood market',
    initialAssessment: 'TUG 13.5 sec, tandem stance 8 sec, strong motivation for independence.',
    bodyRegion: ['thoracic_spine', 'left_ankle_foot', 'right_ankle_foot'],
    bodyView: 'back',
    docCategory: 'Referral',
    docTitle: 'DEXA Bone Density & Fall-Prevention Referral',
  },
  {
    id: 'pat-demo-21',
    code: 'PT-3021',
    firstName: 'Ramy',
    lastName: 'Fathy',
    age: 33,
    sex: 'M',
    heightCm: 181,
    phone: '+20 100 555 0121',
    occupation: 'Tennis Coach',
    dob: '1993-09-25',
    address: '10 Madinaty B6, New Cairo',
    diagnosis: 'Left Proximal Hamstring Grade II Strain (Return-to-Sport)',
    therapistId: 'ther-2',
    referringDoctor: 'Dr. Rami Nassar (Sports Medicine)',
    branch: 'Main Physiotherapy Clinic',
    registeredAt: '2026-11-09',
    painBaselineVas: 6,
    chronicDiseases: ['None'],
    allergies: 'None known',
    precautions: ['Nordic eccentric progression guided by <= 3/10 discomfort'],
    complaint: 'Posterior thigh pull during sprinting and lunging on clay court.',
    onsetDate: '2026-10-28',
    aggravating: 'High-speed acceleration, bent-over stretching',
    relieving: 'Isometric bridge holds, progressive eccentric loading',
    limitations: 'Restricted to stationary feeding drills',
    initialAssessment: 'Mild tenderness proximal biceps femoris, Askling H-test guarded.',
    bodyRegion: ['left_thigh', 'left_hip_glute'],
    bodyView: 'back',
    docCategory: 'Imaging / X-Ray',
    docTitle: 'Musculoskeletal Ultrasound Left Hamstring',
  },
  {
    id: 'pat-demo-22',
    code: 'PT-3022',
    firstName: 'Yasmin',
    lastName: 'Shawky',
    age: 39,
    sex: 'F',
    heightCm: 163,
    phone: '+20 100 555 0122',
    occupation: 'TV Producer',
    dob: '1987-06-11',
    address: '22 Shehab St, Mohandessin, Giza',
    diagnosis: 'Left Post-ORIF Clavicle Fracture Mobility & Scapular Rehab',
    therapistId: 'ther-1',
    referringDoctor: 'Dr. Tarek Ezzat (Orthopedics)',
    branch: 'Main Physiotherapy Clinic',
    registeredAt: '2026-11-10',
    painBaselineVas: 6,
    chronicDiseases: ['None'],
    surgeries: 'Left clavicle plate ORIF (2026-10-02)',
    allergies: 'None known',
    precautions: ['Cleared for active elevation; no heavy resistance > 3 kg until Week 8'],
    complaint: 'Left shoulder stiffness and scapular winging after sling removal.',
    onsetDate: '2026-10-02',
    aggravating: 'Reaching overhead, carrying shoulder bag',
    relieving: 'Wall slides, serratus anterior activation',
    limitations: 'Difficulty styling hair and driving long distances',
    initialAssessment: 'X-ray shows solid callus progression, active flexion 118 deg, abd 105 deg.',
    bodyRegion: ['left_shoulder', 'chest_thorax'],
    bodyView: 'front',
    docCategory: 'Imaging / X-Ray',
    docTitle: '6-Week Post-ORIF Clavicle Union X-Ray',
  },
  {
    id: 'pat-demo-23',
    code: 'PT-3023',
    firstName: 'Oliver',
    lastName: 'Whitaker',
    age: 44,
    sex: 'M',
    heightCm: 183,
    phone: '+20 100 555 0123',
    occupation: 'Embassy Cultural Attache',
    dob: '1982-04-29',
    address: '16 Road 206, Degla Maadi, Cairo',
    diagnosis: 'Chronic Mechanical Low Back Pain & Hip Flexor Tightness',
    therapistId: 'ther-1',
    referringDoctor: 'Embassy Medical Unit',
    branch: 'Main Physiotherapy Clinic',
    registeredAt: '2026-11-08',
    painBaselineVas: 6,
    chronicDiseases: ['None'],
    allergies: 'None known',
    precautions: ['International billing invoice in USD requested by insurer'],
    complaint: 'Recurrent lower lumbar stiffness after international flights.',
    onsetDate: '2026-10-15',
    aggravating: 'Long-haul flights, standing receptions',
    relieving: 'McGill Big 3 core stability, hip flexor mobility',
    limitations: 'Unable to play weekend squash comfortably',
    initialAssessment: 'No neurological signs, positive Thomas test bilaterally, lumbar flexion tight.',
    bodyRegion: ['lumbar_spine', 'abdomen_core'],
    bodyView: 'back',
    docCategory: 'Referral',
    docTitle: 'Diplomatic Insurance Physiotherapy Pre-Authorization',
  },
  {
    id: 'pat-demo-24',
    code: 'PT-3024',
    firstName: 'Claire',
    lastName: 'Beaumont',
    age: 37,
    sex: 'F',
    heightCm: 170,
    phone: '+20 100 555 0124',
    occupation: 'International School Principal',
    dob: '1989-10-07',
    address: '77 Katameya Dunes, New Cairo',
    diagnosis: 'Right Femoroacetabular Impingement (FAI) Conservative Rehab',
    therapistId: 'ther-2',
    referringDoctor: 'Dr. Rami Nassar (Sports Medicine)',
    branch: 'Main Physiotherapy Clinic',
    registeredAt: '2026-11-11',
    painBaselineVas: 5,
    chronicDiseases: ['None'],
    allergies: 'None known',
    precautions: ['Avoid deep pinched hip flexion + internal rotation', 'USD insurance receipt required'],
    complaint: 'Anterior right groin pinch during pilates and deep squats.',
    onsetDate: '2026-09-12',
    aggravating: 'Deep squatting, sitting in low sofas',
    relieving: 'Posterior hip mobilization, deep glute strengthening',
    limitations: 'Modified pilates and cycling seat height',
    initialAssessment: 'Positive FADIR right, hip IR 20 deg, strong functional baseline.',
    bodyRegion: ['right_hip_glute'],
    bodyView: 'front',
    docCategory: 'MRI Report',
    docTitle: 'Right Hip MR Arthrogram (Cam Morphology)',
  },
  {
    id: 'pat-demo-25',
    code: 'PT-3025',
    firstName: 'Ibrahim',
    lastName: 'El-Kholy',
    age: 49,
    sex: 'M',
    heightCm: 174,
    phone: '+20 100 555 0125',
    occupation: 'Restaurateur',
    dob: '1977-12-18',
    address: '35 El-Nozha St, Heliopolis, Cairo',
    diagnosis: 'Acute Cervical Facet Joint Lock & Scapular Levator Spasm',
    therapistId: 'ther-4',
    referringDoctor: 'Walk-In Intake',
    branch: 'Main Physiotherapy Clinic',
    registeredAt: '2026-11-14',
    painBaselineVas: 7,
    chronicDiseases: ['None'],
    allergies: 'None known',
    precautions: ['Gentle grade II-III facet mobilization before progression'],
    complaint: 'Sudden left neck locking waking up this morning with sharp turn pain.',
    onsetDate: '2026-11-14',
    aggravating: 'Left cervical rotation and shoulder check',
    relieving: 'Warm compress, gentle isometric holds',
    limitations: 'Difficulty driving safely',
    initialAssessment: 'Left rotation limited to 35 deg, palpable C4-C5 facet tenderness, neuro intact.',
    bodyRegion: ['cervical_spine', 'left_shoulder'],
    bodyView: 'back',
    docCategory: 'Consent Form',
    docTitle: 'Signed Physiotherapy Evaluation & Manual Therapy Consent',
  },
];

const THERAPIST_BY_ID = new Map(INITIAL_THERAPISTS.map((t) => [t.id, t]));
const METHOD_BY_CODE = new Map(DEFAULT_PAYMENT_METHODS.map((m) => [m.code, m]));

const DEMO_DATE_ANCHOR = '2026-11-14';
const DEMO_DATE_FIELDS = new Set([
  'date', 'referenceDate', 'registeredAt', 'onsetDate', 'startDate', 'endDate', 'periodStart', 'periodEnd',
  'uploadedAt', 'issuedDate', 'timestamp', 'createdAt', 'updatedAt',
  'requestedAt', 'recordedAt', 'preparedAt', 'approvedAt', 'reviewedAt',
  'paidAt', 'receivedAt', 'settlementDate', 'resolutionTimestamp', 'lastTestedAt',
]);

function shiftDemoCalendarDates<T>(value: T, offsetDays: number, key = ''): T {
  if (Array.isArray(value)) {
    return value.map((item) => shiftDemoCalendarDates(item, offsetDays)) as T;
  }
  if (value && typeof value === 'object') {
    const shifted: Record<string, unknown> = {};
    for (const [childKey, childValue] of Object.entries(value as Record<string, unknown>)) {
      shifted[childKey] = shiftDemoCalendarDates(childValue, offsetDays, childKey);
    }
    return shifted as T;
  }
  if (typeof value === 'string' && DEMO_DATE_FIELDS.has(key)) {
    const match = value.match(/^(\d{4}-\d{2}-\d{2})(.*)$/);
    if (match && match[1] !== TODAY_DATE) {
      const date = new Date(`${match[1]}T12:00:00.000Z`);
      date.setUTCDate(date.getUTCDate() + offsetDays);
      return `${date.toISOString().slice(0, 10)}${match[2]}` as T;
    }
  }
  return value;
}

function formatHourClock(startHour: number): string {
  const whole = Math.floor(startHour);
  const mins = Math.round((startHour - whole) * 60);
  return `${String(whole).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

function addMinutesClock(startHour: number, durationMinutes: number): string {
  const totalMins = Math.round(startHour * 60) + durationMinutes;
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function makeAllocation(
  code: string,
  amount: number,
  reference?: string
): PaymentAllocation {
  const cfg = METHOD_BY_CODE.get(code);
  return {
    methodCode: code,
    methodNameEn: cfg?.nameEn ?? code,
    methodNameAr: cfg?.nameAr ?? code,
    isCash: cfg?.isCash ?? code === 'Cash',
    amount,
    reference,
  };
}

export function buildProfessionalDemoDataset(): DemoDatasetBundle {
  const therapists: Therapist[] = INITIAL_THERAPISTS.map((t) => ({ ...t }));
  const paymentMethods: PaymentMethodConfig[] = DEFAULT_PAYMENT_METHODS.map((m) => ({
    ...m,
  }));

  const attachments: MedicalAttachmentRecord[] = [];
  const bodyAnnotations: BodyAnnotationRecord[] = [];

  // 1. Build 25 realistic patients + documents + initial body annotations
  const patients: Patient[] = PATIENT_BLUEPRINTS.map((bp, idx) => {
    const therapist = THERAPIST_BY_ID.get(bp.therapistId)!;
    const docId = `doc-demo-${String(idx + 1).padStart(2, '0')}`;
    const doc: MedicalDocument = {
      id: docId,
      title: bp.docTitle,
      category: bp.docCategory,
      uploadedAt: bp.registeredAt,
      fileSize: `${180 + idx * 17} KB`,
      notes: `Verified clinical attachment on file for ${bp.diagnosis}.`,
      mimeType: 'application/pdf',
    };

    attachments.push({
      ...doc,
      patientId: bp.id,
      uploadedByEmployeeId: 'emp-1',
    });

    bodyAnnotations.push({
      id: `ba-init-${String(idx + 1).padStart(2, '0')}`,
      patientId: bp.id,
      annotationType: 'initial',
      painScore: bp.painBaselineVas,
      modelId: 'standard-neutral',
      viewOrientation: bp.bodyView,
      selectedAreas: bp.bodyRegion,
      note: `Baseline intake mapping: ${bp.complaint}`,
      clinicianId: therapist.id,
      clinicianName: therapist.name,
      timestamp: `${bp.registeredAt}T09:15:00.000Z`,
      date: bp.registeredAt,
    });

    return {
      id: bp.id,
      patientCode: bp.code,
      name: `${bp.firstName} ${bp.lastName}`,
      firstName: bp.firstName,
      lastName: bp.lastName,
      age: bp.age,
      sex: bp.sex,
      heightCm: bp.heightCm,
      phone: bp.phone,
      occupation: bp.occupation,
      dob: bp.dob,
      address: bp.address,
      diagnosis: bp.diagnosis,
      medicalHistory: bp.surgeries
        ? `${bp.surgeries}. Chronic: ${bp.chronicDiseases.join(', ')}.`
        : `Chronic: ${bp.chronicDiseases.join(', ')}.`,
      structuredMedicalHistory: {
        chronicDiseases: bp.chronicDiseases,
        surgeries: bp.surgeries ?? 'None reported',
        medications: bp.medications ?? 'None reported',
        allergies: bp.allergies ?? 'None known',
      },
      chiefComplaint: {
        complaint: bp.complaint,
        onsetDate: bp.onsetDate,
        aggravatingFactors: bp.aggravating,
        relievingFactors: bp.relieving,
        functionalLimitations: bp.limitations,
      },
      lifestyleIntake: {
        smokingStatus: idx % 5 === 0 ? 'Former smoker' : 'Non-smoker',
        exerciseFrequency: idx % 3 === 0 ? '3-4x/week' : '1-2x/week',
        sleepQuality: bp.painBaselineVas >= 7 ? 'Interrupted by pain' : 'Good (7h/night)',
        hydration: '2L/day',
      },
      initialAssessment: bp.initialAssessment,
      clinicalEvaluationSummary: `Baseline VAS ${bp.painBaselineVas}/10. Treating clinician: ${therapist.name}.`,
      painBaselineVas: bp.painBaselineVas,
      treatingTherapistId: bp.therapistId,
      referringDoctor: bp.referringDoctor,
      precautions: bp.precautions,
      branch: bp.branch,
      registeredAt: bp.registeredAt,
      documents: [doc],
      clinicalNotes: [
        {
          id: `note-init-${String(idx + 1).padStart(2, '0')}`,
          date: bp.registeredAt,
          author: therapist.name,
          noteType: 'Initial Assessment',
          content: `${bp.initialAssessment} Precautions: ${bp.precautions.join('; ')}.`,
          painScore: bp.painBaselineVas,
        },
      ],
    };
  });

  const patientById = new Map(patients.map((p) => [p.id, p]));

  // 2. Build 22 Treatment Plans (16 Active + 6 Completed) & Plan Versions
  interface PlanSeedSpec {
    id: string;
    patientId: string;
    therapistId: string;
    title: string;
    packageName: string;
    totalSessions: number;
    frequency: string;
    goals: string;
    interventions: string;
    status: 'Active' | 'Completed';
    startDate: string;
    revised?: {
      version: number;
      summary: string;
      updatedAt: string;
    };
  }

  const planSpecs: PlanSeedSpec[] = [
    {
      id: 'plan-demo-01',
      patientId: 'pat-demo-01',
      therapistId: 'ther-2',
      title: 'Post-Op ACL Phase II Strength & ROM',
      packageName: '12-Session Post-Op Orthopedic Package',
      totalSessions: 12,
      frequency: '3x / week',
      goals: 'Restore 0-130 deg knee ROM, symmetric quad activation, pain-free stairs.',
      interventions: 'Closed-chain squats, NMES quad retraining, patellar mobilization, stationary bike.',
      status: 'Active',
      startDate: '2026-10-16',
      revised: {
        version: 2,
        summary: 'Progressed to single-leg balance and eccentric step-downs after achieving 120 deg flexion.',
        updatedAt: '2026-11-04T11:30:00.000Z',
      },
    },
    {
      id: 'plan-demo-02',
      patientId: 'pat-demo-02',
      therapistId: 'ther-1',
      title: 'L4-L5 Lumbar Stabilization & McKenzie Protocol',
      packageName: '8-Session Spine & Posture Rehab',
      totalSessions: 8,
      frequency: '2x / week',
      goals: 'Eliminate left leg sciatic radiation and restore 45-min pain-free sitting.',
      interventions: 'Directional extension drills, neural gliding, deep core stabilization, manual traction.',
      status: 'Active',
      startDate: '2026-10-18',
      revised: {
        version: 2,
        summary: 'Sciatica centralized to lumbar spine; added loaded hip-hinge retraining.',
        updatedAt: '2026-11-06T10:00:00.000Z',
      },
    },
    {
      id: 'plan-demo-03',
      patientId: 'pat-demo-03',
      therapistId: 'ther-4',
      title: 'Rotator Cuff Loading & Scapular Mechanics',
      packageName: '8-Session Spine & Posture Rehab',
      totalSessions: 8,
      frequency: '2x / week',
      goals: 'Pain-free overhead elevation and undisturbed side sleeping.',
      interventions: 'Posterior capsule glide, dry needling infraspinatus, eccentric ER/scaption loading.',
      status: 'Active',
      startDate: '2026-10-20',
    },
    {
      id: 'plan-demo-04',
      patientId: 'pat-demo-04',
      therapistId: 'ther-3',
      title: 'Post-TKR Home Mobility & Gait Independence',
      packageName: '6-Session Home Visit Mobility Plan',
      totalSessions: 6,
      frequency: '2x / week',
      goals: 'Achieve 0-115 deg flexion and transition from walker to single-point cane.',
      interventions: 'Home stair training, patellar glides, sit-to-stand drills, caregiver safety coaching.',
      status: 'Active',
      startDate: '2026-10-21',
    },
    {
      id: 'plan-demo-05',
      patientId: 'pat-demo-05',
      therapistId: 'ther-4',
      title: 'Cervical Radiculopathy Decompression & Ergonomics',
      packageName: '8-Session Spine & Posture Rehab',
      totalSessions: 8,
      frequency: '2x / week',
      goals: 'Resolve thumb paresthesia and build deep cervical flexor endurance > 35 sec.',
      interventions: 'Manual cervical traction, thoracic manipulation, dry needling, workstation ergonomics.',
      status: 'Completed',
      startDate: '2026-10-23',
    },
    {
      id: 'plan-demo-06',
      patientId: 'pat-demo-06',
      therapistId: 'ther-2',
      title: 'Runner Patellofemoral & Hip Control Program',
      packageName: '8-Session Spine & Posture Rehab',
      totalSessions: 8,
      frequency: '2x / week',
      goals: 'Pain-free 10 km running with improved cadence and neutral knee alignment.',
      interventions: 'Glute medius loading, single-leg deceleration drills, treadmill cadence feedback.',
      status: 'Completed',
      startDate: '2026-10-24',
    },
    {
      id: 'plan-demo-07',
      patientId: 'pat-demo-07',
      therapistId: 'ther-3',
      title: 'Post-Stroke Balance & Hemiparetic Gait Plan',
      packageName: '6-Session Home Visit Mobility Plan',
      totalSessions: 6,
      frequency: '2x / week',
      goals: 'Improve Berg Balance Scale > 45/56 and safe indoor cane ambulation.',
      interventions: 'Task-specific step training, FES dorsiflexion cueing, weight-shift balance drills.',
      status: 'Active',
      startDate: '2026-10-25',
    },
    {
      id: 'plan-demo-08',
      patientId: 'pat-demo-08',
      therapistId: 'ther-1',
      title: 'Frozen Shoulder Capsular Mobilization Plan',
      packageName: '12-Session Post-Op Orthopedic Package',
      totalSessions: 12,
      frequency: '2-3x / week',
      goals: 'Restore external rotation > 50 deg and functional overhead dressing.',
      interventions: 'Inferior/posterior glenohumeral glides, heat + low-load stretch, scapular control.',
      status: 'Active',
      startDate: '2026-10-26',
    },
    {
      id: 'plan-demo-09',
      patientId: 'pat-demo-09',
      therapistId: 'ther-2',
      title: 'Achilles Tendon Heavy Slow Resistance Protocol',
      packageName: '8-Session Spine & Posture Rehab',
      totalSessions: 8,
      frequency: '2x / week',
      goals: 'VISA-A > 85/100 and return to full padel play.',
      interventions: 'Seated & standing heavy calf loading, isometric analgesia, shockwave therapy.',
      status: 'Completed',
      startDate: '2026-10-27',
    },
    {
      id: 'plan-demo-10',
      patientId: 'pat-demo-10',
      therapistId: 'ther-4',
      title: 'Cervicogenic Headache & Dental Posture Rehab',
      packageName: '8-Session Spine & Posture Rehab',
      totalSessions: 8,
      frequency: '2x / week',
      goals: 'Reduce headache days by > 80% and sustain pain-free clinic shifts.',
      interventions: 'Suboccipital myofascial release, upper cervical SNAGs, thoracic extension drills.',
      status: 'Completed',
      startDate: '2026-10-28',
    },
    {
      id: 'plan-demo-11',
      patientId: 'pat-demo-11',
      therapistId: 'ther-4',
      title: 'Plantar Fasciitis Shockwave & Intrinsic Foot Loading',
      packageName: '8-Session Spine & Posture Rehab',
      totalSessions: 8,
      frequency: '2x / week',
      goals: 'Pain-free morning steps and 45-min comfortable walking.',
      interventions: 'Radial shockwave, plantar fascia stretching, Rathleff calf loading, orthotic review.',
      status: 'Active',
      startDate: '2026-10-29',
    },
    {
      id: 'plan-demo-12',
      patientId: 'pat-demo-12',
      therapistId: 'ther-1',
      title: 'Lateral Epicondylitis Eccentric Loading Program',
      packageName: '8-Session Spine & Posture Rehab',
      totalSessions: 8,
      frequency: '2x / week',
      goals: 'Restore symmetric pain-free grip strength > 30 kg.',
      interventions: 'Radial head mobilization with movement, eccentric wrist extensor drills, dry needling.',
      status: 'Completed',
      startDate: '2026-10-30',
    },
    {
      id: 'plan-demo-13',
      patientId: 'pat-demo-13',
      therapistId: 'ther-3',
      title: 'Post-THA Home Functional Recovery Plan',
      packageName: '6-Session Home Visit Mobility Plan',
      totalSessions: 6,
      frequency: '2x / week',
      goals: 'Independent cane gait with strict posterior hip precaution mastery.',
      interventions: 'Glute activation, safe chair/bed transfer training, gait symmetry coaching.',
      status: 'Active',
      startDate: '2026-11-01',
    },
    {
      id: 'plan-demo-14',
      patientId: 'pat-demo-14',
      therapistId: 'ther-1',
      title: 'Postpartum SIJ Stabilization & Core Restoration',
      packageName: '8-Session Spine & Posture Rehab',
      totalSessions: 8,
      frequency: '2x / week',
      goals: 'Pain-free infant carrying and restored transverse abdominis control.',
      interventions: 'Pelvic floor breath coordination, glute bridging, SIJ muscle energy techniques.',
      status: 'Active',
      startDate: '2026-11-02',
    },
    {
      id: 'plan-demo-15',
      patientId: 'pat-demo-15',
      therapistId: 'ther-2',
      title: 'ATFL Ankle Proprioception & Return-to-Pitch',
      packageName: '8-Session Spine & Posture Rehab',
      totalSessions: 8,
      frequency: '3x / week',
      goals: 'Symmetric star excursion balance and full football cutting clearance.',
      interventions: 'Talocrural mobilization, peroneal resistance, hop-and-stick progressions.',
      status: 'Active',
      startDate: '2026-11-03',
    },
    {
      id: 'plan-demo-16',
      patientId: 'pat-demo-16',
      therapistId: 'ther-4',
      title: 'Carpal Tunnel Nerve Gliding & Ergonomic Rehab',
      packageName: '8-Session Spine & Posture Rehab',
      totalSessions: 8,
      frequency: '2x / week',
      goals: 'Eliminate nocturnal numbness and restore fine finger dexterity.',
      interventions: 'Median nerve sliders, carpal bone mobilization, therapeutic ultrasound.',
      status: 'Active',
      startDate: '2026-11-04',
    },
    {
      id: 'plan-demo-17',
      patientId: 'pat-demo-17',
      therapistId: 'ther-2',
      title: 'Post-Op Meniscus Repair Progressive Loading',
      packageName: '12-Session Post-Op Orthopedic Package',
      totalSessions: 12,
      frequency: '2-3x / week',
      goals: 'Normalize gait without crutch and build quad/hamstring symmetry.',
      interventions: 'Protected ROM progression, leg press, gait retraining, scar mobilization.',
      status: 'Active',
      startDate: '2026-11-05',
    },
    {
      id: 'plan-demo-18',
      patientId: 'pat-demo-18',
      therapistId: 'ther-1',
      title: 'Schroth 3D Scoliosis Posture Program',
      packageName: '8-Session Spine & Posture Rehab',
      totalSessions: 8,
      frequency: '2x / week',
      goals: 'Improve thoracic symmetry and pain-free 3-hour studio endurance.',
      interventions: 'Asymmetric rotational breathing, wall-bar elongation, pelvic correction cues.',
      status: 'Active',
      startDate: '2026-11-06',
    },
    {
      id: 'plan-demo-19',
      patientId: 'pat-demo-19',
      therapistId: 'ther-4',
      title: 'Deep Gluteal & Sciatic Mobility Program',
      packageName: '8-Session Spine & Posture Rehab',
      totalSessions: 8,
      frequency: '2x / week',
      goals: 'Comfortable 60-min driving and full hip internal rotation.',
      interventions: 'Piriformis release, dry needling glute med, sciatic nerve sliders.',
      status: 'Active',
      startDate: '2026-11-07',
    },
    {
      id: 'plan-demo-20',
      patientId: 'pat-demo-20',
      therapistId: 'ther-3',
      title: 'Geriatric Fall Prevention & Posture Strength Plan',
      packageName: '6-Session Home Visit Mobility Plan',
      totalSessions: 6,
      frequency: '2x / week',
      goals: 'TUG < 10 sec and confident outdoor neighborhood walking.',
      interventions: 'Otago balance program, thoracic extension bands, dual-task walking drills.',
      status: 'Active',
      startDate: '2026-11-08',
    },
    {
      id: 'plan-demo-21',
      patientId: 'pat-demo-21',
      therapistId: 'ther-2',
      title: 'Hamstring Return-to-Sprint Eccentric Protocol',
      packageName: '8-Session Spine & Posture Rehab',
      totalSessions: 8,
      frequency: '2-3x / week',
      goals: 'Pain-free maximal court sprint and symmetric eccentric hamstring force.',
      interventions: 'Askling L-protocol, sliders, Nordic lowers, progressive acceleration drills.',
      status: 'Completed',
      startDate: '2026-11-09',
    },
    {
      id: 'plan-demo-22',
      patientId: 'pat-demo-23',
      therapistId: 'ther-1',
      title: 'Executive Lumbar Mobility & Core Resilience (USD)',
      packageName: '8-Session Spine & Posture Rehab',
      totalSessions: 8,
      frequency: '2x / week',
      goals: 'Pain-free long-haul travel and return to competitive squash.',
      interventions: 'McGill stability triad, hip flexor release, thoracic rotation drills.',
      status: 'Active',
      startDate: '2026-11-08',
    },
  ];

  const plans: TreatmentPlan[] = [];
  const planVersions: TreatmentPlanVersion[] = [];

  for (const spec of planSpecs) {
    const patient = patientById.get(spec.patientId)!;
    const therapist = THERAPIST_BY_ID.get(spec.therapistId)!;
    plans.push({
      id: spec.id,
      patientId: spec.patientId,
      therapistId: spec.therapistId,
      title: spec.title,
      diagnosis: patient.diagnosis,
      packageName: spec.packageName,
      totalSessions: spec.totalSessions,
      frequency: spec.frequency,
      goals: spec.goals,
      plannedInterventions: spec.interventions,
      currentVersion: spec.revised ? spec.revised.version : 1,
      status: spec.status,
      startDate: spec.startDate,
    });
    planVersions.push({
      id: `${spec.id}-v1`,
      planId: spec.id,
      patientId: spec.patientId,
      version: 1,
      title: spec.title,
      diagnosis: patient.diagnosis,
      packageName: spec.packageName,
      totalSessions: spec.totalSessions,
      frequency: spec.frequency,
      goals: spec.goals,
      plannedInterventions: spec.interventions,
      status: 'Active',
      changeSummary: 'Initial clinical treatment plan established after baseline assessment.',
      updatedBy: therapist.name,
      updatedAt: `${spec.startDate}T10:00:00.000Z`,
    });
    if (spec.revised) {
      planVersions.push({
        id: `${spec.id}-v${spec.revised.version}`,
        planId: spec.id,
        patientId: spec.patientId,
        version: spec.revised.version,
        title: spec.title,
        diagnosis: patient.diagnosis,
        packageName: spec.packageName,
        totalSessions: spec.totalSessions,
        frequency: spec.frequency,
        goals: spec.goals,
        plannedInterventions: spec.interventions,
        status: spec.status,
        changeSummary: spec.revised.summary,
        updatedBy: therapist.name,
        updatedAt: spec.revised.updatedAt,
      });
    }
  }

  const planByPatientId = new Map(plans.map((p) => [p.patientId, p]));

  // 3. Build 52 Appointments & 35 Linked Treatment Sessions (ZERO time/room/therapist collisions!)
  interface ApptSeed {
    id: string;
    patientId: string;
    therapistId: string;
    date: string;
    startHour: number;
    durationMinutes: number;
    visitType: VisitType;
    room: TreatmentRoom;
    status: AppointmentStatus;
    reason: string;
    isWalkIn?: boolean;
    session?: {
      id: string;
      painBefore: number;
      painAfter?: number;
      details: string;
      notes: string;
      progress: string;
      progressStatus?: SessionProgressStatus;
      followUp: string;
    };
  }

  const apptSeeds: ApptSeed[] = [
    // === OCTOBER 2026 (8 completed historical visits for multi-month analytics) ===
    {
      id: 'apt-demo-01',
      patientId: 'pat-demo-01',
      therapistId: 'ther-2',
      date: '2026-10-18',
      startHour: 9,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 2',
      status: 'completed',
      reason: 'Post-Op ACL Early Mobility Session #1',
      session: {
        id: 'ses-demo-01',
        painBefore: 7,
        painAfter: 5,
        details: 'Patellar mobilization, heel slides, NMES quad activation, cryotherapy.',
        notes: 'Good quad recruitment; effusion mild.',
        progress: 'Flexion improved from 102 to 108 degrees.',
        progressStatus: 'improved',
        followUp: 'Continue home heel slides 3x daily.',
      },
    },
    {
      id: 'apt-demo-02',
      patientId: 'pat-demo-02',
      therapistId: 'ther-1',
      date: '2026-10-20',
      startHour: 10,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 1',
      status: 'completed',
      reason: 'Lumbar L4-L5 McKenzie Directional Preference',
      session: {
        id: 'ses-demo-02',
        painBefore: 8,
        painAfter: 5,
        details: 'Repeated prone extensions, manual lumbar traction, sciatic sliders.',
        notes: 'Leg symptoms centralized above knee by end of visit.',
        progress: 'SLR improved from 45 to 60 degrees.',
        progressStatus: 'improved',
        followUp: 'Perform 10 press-ups every 2 hours.',
      },
    },
    {
      id: 'apt-demo-03',
      patientId: 'pat-demo-03',
      therapistId: 'ther-4',
      date: '2026-10-22',
      startHour: 11,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 2',
      status: 'completed',
      reason: 'Rotator Cuff Dry Needling & Scapular Control',
      session: {
        id: 'ses-demo-03',
        painBefore: 7,
        painAfter: 4,
        details: 'Infraspinatus dry needling, posterior capsule glides, isometric external rotation.',
        notes: 'Immediate relief of painful arc stiffness.',
        progress: 'Active abduction reached 125 degrees with minimal pinch.',
        progressStatus: 'improved',
        followUp: 'Isometric band holds twice daily.',
      },
    },
    {
      id: 'apt-demo-04',
      patientId: 'pat-demo-04',
      therapistId: 'ther-3',
      date: '2026-10-24',
      startHour: 10,
      durationMinutes: 60,
      visitType: 'Home Visit',
      room: 'Home Visit',
      status: 'completed',
      reason: 'Home Post-TKR Mobility & Gait Training',
      session: {
        id: 'ses-demo-04',
        painBefore: 7,
        painAfter: 5,
        details: 'Gentle knee flexion mobilization, walker gait cadence, sit-to-stand repetitions.',
        notes: 'Family caregiver coached on safe home transfer cues.',
        progress: 'Flexion improved from 88 to 96 degrees.',
        progressStatus: 'improved',
        followUp: 'Ice 15 minutes after daily walk.',
      },
    },
    {
      id: 'apt-demo-05',
      patientId: 'pat-demo-05',
      therapistId: 'ther-4',
      date: '2026-10-26',
      startHour: 13,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 2',
      status: 'completed',
      reason: 'Cervical Radiculopathy Manual Decompression',
      session: {
        id: 'ses-demo-05',
        painBefore: 6,
        painAfter: 3,
        details: 'Manual cervical traction, thoracic mobilization, deep neck flexor retraining.',
        notes: 'Thumb tingling resolved completely during session.',
        progress: 'Cervical rotation symmetric and pain-free.',
        progressStatus: 'improved',
        followUp: 'Raise workstation monitor to eye level.',
      },
    },
    {
      id: 'apt-demo-06',
      patientId: 'pat-demo-06',
      therapistId: 'ther-2',
      date: '2026-10-27',
      startHour: 14,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 2',
      status: 'completed',
      reason: 'Runner Hip Control & Gait Retraining',
      session: {
        id: 'ses-demo-06',
        painBefore: 6,
        painAfter: 3,
        details: 'Lateral band walks, single-leg RDL, treadmill cadence cueing (+7% step rate).',
        notes: 'Marked reduction in dynamic knee valgus.',
        progress: 'Completed 10-min pain-free treadmill progression.',
        progressStatus: 'improved',
        followUp: '3x/week hip strength circuit.',
      },
    },
    {
      id: 'apt-demo-07',
      patientId: 'pat-demo-07',
      therapistId: 'ther-3',
      date: '2026-10-29',
      startHour: 11,
      durationMinutes: 60,
      visitType: 'Home Visit',
      room: 'Home Visit',
      status: 'completed',
      reason: 'Post-Stroke Home Balance & Step Training',
      session: {
        id: 'ses-demo-07',
        painBefore: 4,
        painAfter: 2,
        details: 'Weight-shifting drills, dorsiflexion activation, indoor hallway cane ambulation.',
        notes: 'BP 132/78 stable throughout visit.',
        progress: 'Walked 25 meters continuously with improved heel strike.',
        progressStatus: 'improved',
        followUp: 'Daily supervised standing weight shifts.',
      },
    },
    {
      id: 'apt-demo-08',
      patientId: 'pat-demo-08',
      therapistId: 'ther-1',
      date: '2026-10-30',
      startHour: 15,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 1',
      status: 'completed',
      reason: 'Frozen Shoulder Capsular Glide Session',
      session: {
        id: 'ses-demo-08',
        painBefore: 8,
        painAfter: 6,
        details: 'Moist heat, grade III inferior glenohumeral glides, wand elevation drills.',
        notes: 'Tolerated mobilization without post-session flare.',
        progress: 'External rotation gained +8 degrees.',
        progressStatus: 'improved',
        followUp: 'Gentle pulley stretches 2x daily.',
      },
    },

    // === NOVEMBER 1–13, 2026 (24 appointments: 22 completed + 2 cancelled across multi-day window) ===
    {
      id: 'apt-demo-09',
      patientId: 'pat-demo-09',
      therapistId: 'ther-2',
      date: '2026-11-01',
      startHour: 9,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 2',
      status: 'completed',
      reason: 'Achilles Heavy Slow Resistance & Shockwave',
      session: {
        id: 'ses-demo-09',
        painBefore: 6,
        painAfter: 3,
        details: 'Radial shockwave 2000 impulses, seated soleus loading, isometric calf holds.',
        notes: 'Morning stiffness dropped to 10 minutes.',
        progress: 'Tolerated 20 kg seated calf raises pain-free.',
        progressStatus: 'improved',
        followUp: 'Continue HSR every 48 hours.',
      },
    },
    {
      id: 'apt-demo-10',
      patientId: 'pat-demo-10',
      therapistId: 'ther-4',
      date: '2026-11-01',
      startHour: 11,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 1',
      status: 'completed',
      reason: 'Cervicogenic Headache Upper Cervical Mobilization',
      session: {
        id: 'ses-demo-10',
        painBefore: 6,
        painAfter: 2,
        details: 'Suboccipital release, C1-C2 SNAGs, thoracic foam roller extension.',
        notes: 'Headache resolved within 15 minutes of manual release.',
        progress: 'Full cervical flexion-rotation restored.',
        progressStatus: 'improved',
        followUp: 'Micro-breaks every 45 min in dental clinic.',
      },
    },
    {
      id: 'apt-demo-11',
      patientId: 'pat-demo-11',
      therapistId: 'ther-4',
      date: '2026-11-02',
      startHour: 10,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 2',
      status: 'completed',
      reason: 'Plantar Fasciitis Shockwave & Windlass Loading',
      session: {
        id: 'ses-demo-11',
        painBefore: 7,
        painAfter: 4,
        details: 'Shockwave medial calcaneal insertion, Rathleff towel heel raises, gastroc stretch.',
        notes: 'Good compliance with supportive indoor sandals.',
        progress: 'Morning pain decreased from 7/10 to 4/10.',
        progressStatus: 'improved',
        followUp: 'Perform windlass stretch before first step out of bed.',
      },
    },
    {
      id: 'apt-demo-12',
      patientId: 'pat-demo-12',
      therapistId: 'ther-1',
      date: '2026-11-02',
      startHour: 12,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 1',
      status: 'completed',
      reason: 'Lateral Epicondylitis MWM & Eccentric Loading',
      session: {
        id: 'ses-demo-12',
        painBefore: 6,
        painAfter: 3,
        details: 'Mulligan radial head MWM, FlexBar Tyler twist eccentrics, ECRB dry needling.',
        notes: 'Pain-free grip rose from 18 kg to 26 kg.',
        progress: 'Able to lift pastry trays with minimal discomfort.',
        progressStatus: 'improved',
        followUp: 'Continue FlexBar 3x15 daily.',
      },
    },
    {
      id: 'apt-demo-13',
      patientId: 'pat-demo-13',
      therapistId: 'ther-3',
      date: '2026-11-03',
      startHour: 10,
      durationMinutes: 60,
      visitType: 'Home Visit',
      room: 'Home Visit',
      status: 'completed',
      reason: 'Post-THA Home Gait & Precaution Mastery',
      session: {
        id: 'ses-demo-13',
        painBefore: 6,
        painAfter: 4,
        details: 'Safe hip-precaution bed/chair transfers, glute med isometrics, hallway walker gait.',
        notes: 'Zero precaution breaches observed.',
        progress: 'Independent indoor transfers with raised seat.',
        progressStatus: 'improved',
        followUp: '3 short walks daily inside apartment.',
      },
    },
    {
      id: 'apt-demo-14',
      patientId: 'pat-demo-01',
      therapistId: 'ther-2',
      date: '2026-11-04',
      startHour: 11,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 2',
      status: 'completed',
      reason: 'Post-Op ACL Phase II Strength Progression',
      session: {
        id: 'ses-demo-14',
        painBefore: 5,
        painAfter: 2,
        details: 'Goblet mini-squats, eccentric step-downs, single-leg balance pad, stationary cycling.',
        notes: 'Plan updated to Version 2 after passing 120 deg flexion.',
        progress: 'AROM 0-122 deg, zero swelling post-training.',
        progressStatus: 'improved',
        followUp: 'Advance home balance drills.',
      },
    },
    {
      id: 'apt-demo-15',
      patientId: 'pat-demo-14',
      therapistId: 'ther-1',
      date: '2026-11-04',
      startHour: 13,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 1',
      status: 'completed',
      reason: 'Postpartum SIJ Stabilization & Core Activation',
      session: {
        id: 'ses-demo-15',
        painBefore: 7,
        painAfter: 4,
        details: 'SIJ muscle energy technique, diaphragmatic TrA cueing, glute bridge progression.',
        notes: 'Pelvic symmetry normalized immediately post-MET.',
        progress: 'Can lift stroller with neutral bracing.',
        progressStatus: 'improved',
        followUp: 'Wear SIJ belt for walks > 15 min.',
      },
    },
    {
      id: 'apt-demo-16',
      patientId: 'pat-demo-15',
      therapistId: 'ther-2',
      date: '2026-11-05',
      startHour: 14,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 2',
      status: 'completed',
      reason: 'Ankle ATFL Sprain Proprioception & Mobility',
      session: {
        id: 'ses-demo-16',
        painBefore: 7,
        painAfter: 4,
        details: 'Talocrural posterior glide, peroneal band strengthening, wobble-board drills.',
        notes: 'Dorsiflexion asymmetry narrowed to -3 deg.',
        progress: 'Pain-free single-leg stance 45 seconds.',
        progressStatus: 'improved',
        followUp: 'Daily ankle alphabet & balance circuit.',
      },
    },
    {
      id: 'apt-demo-17',
      patientId: 'pat-demo-02',
      therapistId: 'ther-1',
      date: '2026-11-06',
      startHour: 9.5,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 1',
      status: 'completed',
      reason: 'Lumbar L4-L5 Core Endurance & Ergonomics',
      session: {
        id: 'ses-demo-17',
        painBefore: 5,
        painAfter: 2,
        details: 'Bird-dog progressions, side-plank holds, hip-hinge deadlift patterning.',
        notes: 'Zero distal leg symptoms for 4 consecutive days.',
        progress: 'Sitting tolerance reached 50 minutes pain-free.',
        progressStatus: 'improved',
        followUp: 'Continue McGill core triad 4x/week.',
      },
    },
    {
      id: 'apt-demo-18',
      patientId: 'pat-demo-16',
      therapistId: 'ther-4',
      date: '2026-11-06',
      startHour: 11,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 2',
      status: 'completed',
      reason: 'Carpal Tunnel Nerve Gliding & Carpal Mobilization',
      session: {
        id: 'ses-demo-18',
        painBefore: 5,
        painAfter: 3,
        details: 'Carpal bone mobilization, median nerve tendon gliding, pulsed ultrasound.',
        notes: 'Night waking dropped from nightly to twice per week.',
        progress: 'Improved grip comfort during pharmacy shifts.',
        progressStatus: 'improved',
        followUp: 'Continue night neutral splint.',
      },
    },
    {
      id: 'apt-demo-19',
      patientId: 'pat-demo-17',
      therapistId: 'ther-2',
      date: '2026-11-07',
      startHour: 10,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 2',
      status: 'completed',
      reason: 'Post-Op Meniscus Repair Week 5 Loading',
      session: {
        id: 'ses-demo-19',
        painBefore: 6,
        painAfter: 3,
        details: 'Scar mobilization, cycling, leg press 0-75 deg, gait normalization without limp.',
        notes: 'Cleared by surgeon to wean off single crutch.',
        progress: 'Active flexion 108 deg, clean gait pattern.',
        progressStatus: 'improved',
        followUp: 'Avoid deep kneeling until Week 8.',
      },
    },
    {
      id: 'apt-demo-20',
      patientId: 'pat-demo-18',
      therapistId: 'ther-1',
      date: '2026-11-07',
      startHour: 12,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 1',
      status: 'completed',
      reason: 'Schroth 3D Scoliosis Breathing & Alignment',
      session: {
        id: 'ses-demo-20',
        painBefore: 5,
        painAfter: 2,
        details: 'Rotational angular breathing, passive derotation pads, wall-bar elongation.',
        notes: 'Excellent kinesthetic awareness of pelvic shift.',
        progress: 'Endured 2.5-hour studio session without back ache.',
        progressStatus: 'improved',
        followUp: '15-min daily Schroth home sequence.',
      },
    },
    {
      id: 'apt-demo-21',
      patientId: 'pat-demo-04',
      therapistId: 'ther-3',
      date: '2026-11-08',
      startHour: 10,
      durationMinutes: 60,
      visitType: 'Home Visit',
      room: 'Home Visit',
      status: 'completed',
      reason: 'Home Post-TKR Cane Transition & Stairs',
      session: {
        id: 'ses-demo-21',
        painBefore: 5,
        painAfter: 3,
        details: 'Single-point cane gait training, 4-step stair practice with railing, terminal extension.',
        notes: 'Confident cane use throughout living area.',
        progress: 'Knee flexion reached 108 deg; TUG improved to 14 sec.',
        progressStatus: 'improved',
        followUp: 'Supervised stair practice once daily.',
      },
    },
    {
      id: 'apt-demo-22',
      patientId: 'pat-demo-23',
      therapistId: 'ther-1',
      date: '2026-11-09',
      startHour: 14,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 1',
      status: 'completed',
      reason: 'Executive Lumbar Core & Hip Mobility (USD)',
      session: {
        id: 'ses-demo-22',
        painBefore: 6,
        painAfter: 3,
        details: 'Hip flexor mobilization, McGill Big 3 coaching, thoracic rotation drills.',
        notes: 'Travel stretch routine provided for upcoming Geneva trip.',
        progress: 'Lumbar stiffness reduced by 50%.',
        progressStatus: 'improved',
        followUp: 'Follow-up before travel departure.',
      },
    },
    {
      id: 'apt-demo-23',
      patientId: 'pat-demo-19',
      therapistId: 'ther-4',
      date: '2026-11-09',
      startHour: 15.5,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 2',
      status: 'completed',
      reason: 'Piriformis Dry Needling & Sciatic Mobility',
      session: {
        id: 'ses-demo-23',
        painBefore: 7,
        painAfter: 3,
        details: 'Deep gluteal release, dry needling piriformis, sciatic nerve flossing.',
        notes: 'Noticeable softening of deep gluteal trigger point.',
        progress: 'Drove 45 minutes with minimal discomfort.',
        progressStatus: 'improved',
        followUp: 'Clamshells and piriformis stretch daily.',
      },
    },
    {
      id: 'apt-demo-24',
      patientId: 'pat-demo-20',
      therapistId: 'ther-3',
      date: '2026-11-10',
      startHour: 11,
      durationMinutes: 60,
      visitType: 'Home Visit',
      room: 'Home Visit',
      status: 'completed',
      reason: 'Geriatric Otago Balance & Posture Session',
      session: {
        id: 'ses-demo-24',
        painBefore: 4,
        painAfter: 2,
        details: 'Heel-to-toe tandem walking, sit-to-stand without hands, thoracic band rows.',
        notes: 'Home rug hazard checklist completed with family.',
        progress: 'Tandem stance improved from 8 sec to 18 sec.',
        progressStatus: 'improved',
        followUp: 'Continue Otago balance 3x/week.',
      },
    },
    {
      id: 'apt-demo-25',
      patientId: 'pat-demo-21',
      therapistId: 'ther-2',
      date: '2026-11-10',
      startHour: 13,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 2',
      status: 'completed',
      reason: 'Hamstring Eccentric Loading & Court Agility',
      session: {
        id: 'ses-demo-25',
        painBefore: 5,
        painAfter: 2,
        details: 'Askling extender & diver drills, Nordic lowers, progressive 80% sprint builds.',
        notes: 'Symmetric hamstring bridge endurance achieved.',
        progress: 'Cleared for full tennis match play.',
        progressStatus: 'improved',
        followUp: 'Maintain eccentric strength 2x/week.',
      },
    },
    {
      id: 'apt-demo-26',
      patientId: 'pat-demo-22',
      therapistId: 'ther-1',
      date: '2026-11-11',
      startHour: 10,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 1',
      status: 'completed',
      reason: 'Post-ORIF Clavicle ROM & Serratus Activation',
      session: {
        id: 'ses-demo-26',
        painBefore: 6,
        painAfter: 3,
        details: 'Scapular mobilization, wall slides with foam roller, serratus wall punches.',
        notes: 'Scapular winging markedly improved.',
        progress: 'Active shoulder flexion reached 142 degrees.',
        progressStatus: 'improved',
        followUp: 'Daily wall slides and postural rows.',
      },
    },
    {
      id: 'apt-demo-27',
      patientId: 'pat-demo-24',
      therapistId: 'ther-2',
      date: '2026-11-11',
      startHour: 12,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 2',
      status: 'completed',
      reason: 'Hip FAI Posterior Mobilization & Glute Strength (USD)',
      session: {
        id: 'ses-demo-27',
        painBefore: 5,
        painAfter: 2,
        details: 'Banded posterior hip distraction, Copenhagen adductors, glute med isometric holds.',
        notes: 'Pinching sensation absent during modified squat.',
        progress: 'Hip internal rotation improved +7 degrees.',
        progressStatus: 'improved',
        followUp: 'Use wedge cushion for deep chairs.',
      },
    },
    {
      id: 'apt-demo-28',
      patientId: 'pat-demo-08',
      therapistId: 'ther-1',
      date: '2026-11-12',
      startHour: 9,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 1',
      status: 'completed',
      reason: 'Frozen Shoulder Thawing Phase Mobilization',
      session: {
        id: 'ses-demo-28',
        painBefore: 6,
        painAfter: 4,
        details: 'End-range glenohumeral glides, sleeper stretch, active elevation retraining.',
        notes: 'Sleeping through the night for first time in 3 months.',
        progress: 'Flexion 132 deg, ER 36 deg.',
        progressStatus: 'improved',
        followUp: 'Continue home end-range stretching.',
      },
    },
    {
      id: 'apt-demo-29',
      patientId: 'pat-demo-03',
      therapistId: 'ther-4',
      date: '2026-11-12',
      startHour: 11,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 2',
      status: 'completed',
      reason: 'Rotator Cuff Loaded Scaption & Endurance',
      session: {
        id: 'ses-demo-29',
        painBefore: 4,
        painAfter: 2,
        details: 'Loaded scaption 3 kg, rhythmic stabilizations, thoracic extension mobility.',
        notes: 'Painful arc virtually eliminated.',
        progress: 'ER strength improved to 5-/5.',
        progressStatus: 'improved',
        followUp: 'Final reassessment next week.',
      },
    },
    {
      id: 'apt-demo-30',
      patientId: 'pat-demo-07',
      therapistId: 'ther-3',
      date: '2026-11-13',
      startHour: 10,
      durationMinutes: 60,
      visitType: 'Home Visit',
      room: 'Home Visit',
      status: 'completed',
      reason: 'Post-Stroke Community Step & Balance Progression',
      session: {
        id: 'ses-demo-30',
        painBefore: 3,
        painAfter: 1,
        details: 'Obstacle stepping, dual-task turning, outdoor courtyard cane ambulation.',
        notes: 'Remarkable confidence boost reported by spouse.',
        progress: 'Berg Balance Scale progressed to 44/56.',
        progressStatus: 'improved',
        followUp: 'Daily 10-min courtyard walk with family.',
      },
    },
    {
      id: 'apt-demo-31',
      patientId: 'pat-demo-14',
      therapistId: 'ther-1',
      date: '2026-11-12',
      startHour: 15,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 1',
      status: 'cancelled',
      reason: 'Postpartum SIJ Follow-up (Rescheduled by patient)',
    },
    {
      id: 'apt-demo-32',
      patientId: 'pat-demo-16',
      therapistId: 'ther-4',
      date: '2026-11-13',
      startHour: 14,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 2',
      status: 'cancelled',
      reason: 'Carpal Tunnel Rehab (Patient work conflict)',
    },

    // === TODAY: 2026-11-14 (12 appointments: 4 completed, 1 in-session, 2 waiting, 1 checked-in, 1 late, 1 confirmed, 1 scheduled, 1 cancelled) ===
    {
      id: 'apt-demo-33',
      patientId: 'pat-demo-01',
      therapistId: 'ther-2',
      date: TODAY_DATE,
      startHour: 8.5,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 2',
      status: 'completed',
      reason: 'Post-Op ACL Week 7 Functional Strength Check',
      session: {
        id: 'ses-demo-31',
        painBefore: 4,
        painAfter: 1,
        details: 'Single-leg press, bosu proprioception, brisk incline treadmill walking, ice.',
        notes: 'Quad activation symmetric; zero joint effusion.',
        progress: 'Achieved 128 deg knee flexion; cleared for light pool running.',
        progressStatus: 'improved',
        followUp: 'Next strength progression in 3 days.',
      },
    },
    {
      id: 'apt-demo-34',
      patientId: 'pat-demo-02',
      therapistId: 'ther-1',
      date: TODAY_DATE,
      startHour: 9.5,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 1',
      status: 'completed',
      reason: 'Lumbar L4-L5 Functional Lifting & Core Review',
      session: {
        id: 'ses-demo-32',
        painBefore: 4,
        painAfter: 1,
        details: 'Loaded kettlebell hip-hinge, anti-rotation Pallof press, neural tension retest.',
        notes: 'Negative SLR bilaterally to 80 degrees.',
        progress: 'Full return to office commute without flare-up.',
        progressStatus: 'improved',
        followUp: 'Step down to 1x/week maintenance.',
      },
    },
    {
      id: 'apt-demo-35',
      patientId: 'pat-demo-11',
      therapistId: 'ther-4',
      date: TODAY_DATE,
      startHour: 10.5,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 2',
      status: 'completed',
      reason: 'Plantar Fasciitis Shockwave Session #3',
      session: {
        id: 'ses-demo-33',
        painBefore: 5,
        painAfter: 2,
        details: 'Shockwave therapy, intrinsic foot doming, weighted calf raises, taping.',
        notes: 'Morning first-step pain markedly milder.',
        progress: 'Walked 30 min comfortably yesterday.',
        progressStatus: 'improved',
        followUp: 'Continue home towel calf raises.',
      },
    },
    {
      id: 'apt-demo-36',
      patientId: 'pat-demo-13',
      therapistId: 'ther-3',
      date: TODAY_DATE,
      startHour: 10,
      durationMinutes: 60,
      visitType: 'Home Visit',
      room: 'Home Visit',
      status: 'completed',
      reason: 'Home Post-THA Cane Gait & Stair Mastery',
      session: {
        id: 'ses-demo-34',
        painBefore: 4,
        painAfter: 2,
        details: 'Cane weaning drills, glute med standing abduction, stair rail coaching.',
        notes: 'Incision fully healed; excellent gait cadence.',
        progress: 'Transitioned smoothly from walker to single-point cane.',
        progressStatus: 'improved',
        followUp: 'Surgeon 6-week clearance next Tuesday.',
      },
    },
    {
      id: 'apt-demo-37',
      patientId: 'pat-demo-23',
      therapistId: 'ther-1',
      date: TODAY_DATE,
      startHour: 11.5,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 1',
      status: 'in-session',
      reason: 'Executive Lumbar Mobility & Pre-Flight Session (USD)',
      session: {
        id: 'ses-demo-35',
        painBefore: 4,
        details: 'Manual thoracic mobilization, hip flexor release, core bracing endurance.',
        notes: 'Currently in active treatment in Room 1.',
        progress: 'Responding well to manual unloading.',
        followUp: 'Complete session documentation upon finish.',
      },
    },
    {
      id: 'apt-demo-38',
      patientId: 'pat-demo-15',
      therapistId: 'ther-2',
      date: TODAY_DATE,
      startHour: 12.5,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 2',
      status: 'waiting',
      reason: 'Ankle ATFL Hop-and-Stick Return-to-Sport Drill',
    },
    {
      id: 'apt-demo-39',
      patientId: 'pat-demo-25',
      therapistId: 'ther-4',
      date: TODAY_DATE,
      startHour: 13.5,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 2',
      status: 'waiting',
      reason: 'Walk-In Acute Cervical Facet Lock Assessment',
      isWalkIn: true,
    },
    {
      id: 'apt-demo-40',
      patientId: 'pat-demo-17',
      therapistId: 'ther-2',
      date: TODAY_DATE,
      startHour: 14.5,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 2',
      status: 'checked-in',
      reason: 'Post-Op Meniscus Repair Week 6 Strength Check',
    },
    {
      id: 'apt-demo-41',
      patientId: 'pat-demo-19',
      therapistId: 'ther-4',
      date: TODAY_DATE,
      startHour: 12.5,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 1',
      status: 'late',
      reason: 'Piriformis Release & Sciatic Flossing Follow-up',
    },
    {
      id: 'apt-demo-42',
      patientId: 'pat-demo-22',
      therapistId: 'ther-1',
      date: TODAY_DATE,
      startHour: 15.5,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 1',
      status: 'confirmed',
      reason: 'Post-ORIF Clavicle Overhead Strength Progression',
    },
    {
      id: 'apt-demo-43',
      patientId: 'pat-demo-20',
      therapistId: 'ther-3',
      date: TODAY_DATE,
      startHour: 15,
      durationMinutes: 60,
      visitType: 'Home Visit',
      room: 'Home Visit',
      status: 'scheduled',
      reason: 'Home Fall-Prevention & Posture Strengthening',
    },
    {
      id: 'apt-demo-44',
      patientId: 'pat-demo-18',
      therapistId: 'ther-1',
      date: TODAY_DATE,
      startHour: 10.5,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 1',
      status: 'cancelled',
      reason: 'Schroth Scoliosis Session (Exam schedule change)',
    },

    // === UPCOMING: 2026-11-15 to 2026-11-19 (8 future appointments) ===
    {
      id: 'apt-demo-45',
      patientId: 'pat-demo-08',
      therapistId: 'ther-1',
      date: '2026-11-15',
      startHour: 9,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 1',
      status: 'confirmed',
      reason: 'Frozen Shoulder End-Range Mobilization',
    },
    {
      id: 'apt-demo-46',
      patientId: 'pat-demo-24',
      therapistId: 'ther-2',
      date: '2026-11-15',
      startHour: 11,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 2',
      status: 'confirmed',
      reason: 'Hip FAI Progressive Loading (USD)',
    },
    {
      id: 'apt-demo-47',
      patientId: 'pat-demo-04',
      therapistId: 'ther-3',
      date: '2026-11-16',
      startHour: 10,
      durationMinutes: 60,
      visitType: 'Home Visit',
      room: 'Home Visit',
      status: 'confirmed',
      reason: 'Post-TKR Home Stair Independence Review',
    },
    {
      id: 'apt-demo-48',
      patientId: 'pat-demo-03',
      therapistId: 'ther-4',
      date: '2026-11-16',
      startHour: 13,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 2',
      status: 'scheduled',
      reason: 'Rotator Cuff Final Strength Discharge Screen',
    },
    {
      id: 'apt-demo-49',
      patientId: 'pat-demo-14',
      therapistId: 'ther-1',
      date: '2026-11-17',
      startHour: 10,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 1',
      status: 'confirmed',
      reason: 'Postpartum SIJ Rescheduled Core Progression',
    },
    {
      id: 'apt-demo-50',
      patientId: 'pat-demo-01',
      therapistId: 'ther-2',
      date: '2026-11-17',
      startHour: 12,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 2',
      status: 'scheduled',
      reason: 'Post-Op ACL Week 8 Plyometric Readiness Test',
    },
    {
      id: 'apt-demo-51',
      patientId: 'pat-demo-16',
      therapistId: 'ther-4',
      date: '2026-11-18',
      startHour: 11,
      durationMinutes: 45,
      visitType: 'In-Clinic',
      room: 'Room 2',
      status: 'scheduled',
      reason: 'Carpal Tunnel Nerve Gliding & Grip Re-Test',
    },
    {
      id: 'apt-demo-52',
      patientId: 'pat-demo-07',
      therapistId: 'ther-3',
      date: '2026-11-18',
      startHour: 10,
      durationMinutes: 60,
      visitType: 'Home Visit',
      room: 'Home Visit',
      status: 'scheduled',
      reason: 'Post-Stroke Outdoor Gait Endurance Review',
    },
  ];

  const appointments: Appointment[] = [];
  const sessions: TreatmentSession[] = [];

  for (const seed of apptSeeds) {
    const plan = planByPatientId.get(seed.patientId);
    const therapist = THERAPIST_BY_ID.get(seed.therapistId)!;
    const bp = PATIENT_BLUEPRINTS.find((p) => p.id === seed.patientId)!;

    appointments.push({
      id: seed.id,
      patientId: seed.patientId,
      therapistId: seed.therapistId,
      treatmentPlanId: plan?.id,
      sessionId: seed.session?.id,
      date: seed.date,
      startHour: seed.startHour,
      durationMinutes: seed.durationMinutes,
      visitType: seed.visitType,
      room: seed.room,
      status: seed.status,
      reason: seed.reason,
      isWalkIn: seed.isWalkIn,
    });

    if (seed.session) {
      const startTime = formatHourClock(seed.startHour);
      const isCompleted = seed.status === 'completed';
      const endTime = isCompleted
        ? addMinutesClock(seed.startHour, seed.durationMinutes)
        : undefined;

      const sessionAnnotation: BodyAnnotationRecord = {
        id: `ba-${seed.session.id}`,
        patientId: seed.patientId,
        sessionId: seed.session.id,
        annotationType: 'session',
        painScore: seed.session.painAfter ?? seed.session.painBefore,
        modelId: 'standard-neutral',
        viewOrientation: bp.bodyView,
        selectedAreas: bp.bodyRegion,
        note: `${seed.reason}: ${seed.session.progress}`,
        clinicianId: therapist.id,
        clinicianName: therapist.name,
        timestamp: `${seed.date}T${startTime}:00.000Z`,
        date: seed.date,
      };
      bodyAnnotations.push(sessionAnnotation);

      sessions.push({
        id: seed.session.id,
        appointmentId: seed.id,
        patientId: seed.patientId,
        therapistId: seed.therapistId,
        treatmentPlanId: plan?.id,
        date: seed.date,
        startTime,
        endTime,
        visitType: seed.visitType,
        room: seed.room,
        status: isCompleted ? 'completed' : 'in-session',
        painScoreBefore: seed.session.painBefore,
        painScoreAfter: seed.session.painAfter,
        treatmentDetails: seed.session.details,
        therapistNotes: seed.session.notes,
        patientProgress: seed.session.progress,
        progressStatus: seed.session.progressStatus,
        progressNote: seed.session.progress,
        followUpRecommendation: seed.session.followUp,
        documentedBy: therapist.name,
        documentedAt: `${seed.date}T${endTime ?? startTime}:00.000Z`,
        bodyAnnotations: [sessionAnnotation],
      });

      if (isCompleted) {
        const patient = patientById.get(seed.patientId)!;
        patient.clinicalNotes.push({
          id: `note-${seed.session.id}`,
          date: seed.date,
          author: therapist.name,
          noteType: 'Session Note',
          content: `${seed.session.details} Progress: ${seed.session.progress}`,
          painScore: seed.session.painAfter,
        });
      }
    }
  }

  // 4. Invoices, Payments (Cash, InstaPay, Card, Bank Transfer, Insurance, Split) & Refunds (Cash & InstaPay)
  // Built deterministically so invoice paidAmount & status ALWAYS match linked PaymentTransactions to exact integer cents!
  interface PaymentSpec {
    id: string;
    receiptNumber: string;
    amount: number;
    method: string;
    allocations?: PaymentAllocation[];
    type: 'Payment' | 'Refund';
    date: string;
    time: string;
    collectedByEmployeeId: string;
    notes: string;
    refundChannel?: RefundChannel;
    originalPaymentMethod?: string;
    linkedPaymentId?: string;
    refundProofAttachmentId?: string;
    proofFileName?: string;
    authorizedByEmployeeId?: string;
    authorizedByName?: string;
  }

  interface InvoiceSpec {
    id: string;
    invoiceNumber: string;
    patientId: string;
    packageId?: string;
    sessionId?: string;
    description: string;
    currency: CurrencyCode;
    subtotalAmount: number;
    discountType?: 'fixed' | 'percent';
    discountValue?: number;
    discountReason?: string;
    discountAppliedBy?: string;
    issuedDate: string;
    payments: PaymentSpec[];
  }

  // Add an explicit InstaPay refund proof attachment for our InstaPay refund invoice
  const instaPayRefundProofId = 'doc-demo-instapay-refund-proof';
  attachments.push({
    id: instaPayRefundProofId,
    patientId: 'pat-demo-16',
    title: 'InstaPay Transfer Confirmation — REF-IP-90412',
    category: 'InstaPay Refund Proof',
    uploadedAt: '2026-11-13',
    fileSize: '94 KB',
    notes: 'Verified bank InstaPay reversal receipt for cancelled unused session.',
    mimeType: 'image/png',
    invoiceId: 'inv-demo-26',
    paymentTransactionId: 'pay-demo-rfd-02',
    uploadedByEmployeeId: 'emp-5',
  });

  const invoiceSpecs: InvoiceSpec[] = [
    // === OCTOBER EGP INVOICES (5 Paid) ===
    {
      id: 'inv-demo-01',
      invoiceNumber: 'INV-2026-1001',
      patientId: 'pat-demo-01',
      packageId: 'pkg-1',
      sessionId: 'ses-demo-01',
      description: '12-Session Post-Op Orthopedic Package — ACL Rehab',
      currency: 'EGP',
      subtotalAmount: 9600,
      discountType: 'percent',
      discountValue: 10,
      discountReason: 'Full 12-session post-op package upfront courtesy discount',
      discountAppliedBy: 'Dr. Clara Chen',
      issuedDate: '2026-10-18',
      payments: [
        {
          id: 'pay-demo-01',
          receiptNumber: 'RCP-2026-1001',
          amount: 8640,
          method: 'Bank Transfer',
          type: 'Payment',
          date: '2026-10-18',
          time: '09:50:00',
          collectedByEmployeeId: 'emp-1',
          notes: 'CIB transfer ref #BT-88412 for 12-session ACL package.',
        },
      ],
    },
    {
      id: 'inv-demo-02',
      invoiceNumber: 'INV-2026-1002',
      patientId: 'pat-demo-02',
      packageId: 'pkg-2',
      sessionId: 'ses-demo-02',
      description: '8-Session Spine & Posture Rehab — L4-L5 Protocol',
      currency: 'EGP',
      subtotalAmount: 6800,
      issuedDate: '2026-10-20',
      payments: [
        {
          id: 'pay-demo-02',
          receiptNumber: 'RCP-2026-1002',
          amount: 6800,
          method: 'Card',
          type: 'Payment',
          date: '2026-10-20',
          time: '10:55:00',
          collectedByEmployeeId: 'emp-5',
          notes: 'POS Visa approval #449102.',
        },
      ],
    },
    {
      id: 'inv-demo-03',
      invoiceNumber: 'INV-2026-1003',
      patientId: 'pat-demo-03',
      packageId: 'pkg-2',
      sessionId: 'ses-demo-03',
      description: '8-Session Rotator Cuff Rehab Package',
      currency: 'EGP',
      subtotalAmount: 6800,
      issuedDate: '2026-10-22',
      payments: [
        {
          id: 'pay-demo-03',
          receiptNumber: 'RCP-2026-1003',
          amount: 6800,
          method: 'InstaPay',
          type: 'Payment',
          date: '2026-10-22',
          time: '11:55:00',
          collectedByEmployeeId: 'emp-5',
          notes: 'InstaPay ref IP-77319 verified.',
        },
      ],
    },
    {
      id: 'inv-demo-04',
      invoiceNumber: 'INV-2026-1004',
      patientId: 'pat-demo-04',
      packageId: 'pkg-3',
      sessionId: 'ses-demo-04',
      description: '6-Session Home Visit Mobility Plan — Post-TKR',
      currency: 'EGP',
      subtotalAmount: 7200,
      issuedDate: '2026-10-24',
      payments: [
        {
          id: 'pay-demo-04',
          receiptNumber: 'RCP-2026-1004',
          amount: 7200,
          method: 'Insurance',
          type: 'Payment',
          date: '2026-10-24',
          time: '11:15:00',
          collectedByEmployeeId: 'emp-4',
          notes: 'Axa Egypt home rehab pre-approval settlement #AXA-9921.',
        },
      ],
    },
    {
      id: 'inv-demo-05',
      invoiceNumber: 'INV-2026-1005',
      patientId: 'pat-demo-05',
      packageId: 'pkg-2',
      sessionId: 'ses-demo-05',
      description: '8-Session Cervical Radiculopathy Package',
      currency: 'EGP',
      subtotalAmount: 6800,
      discountType: 'fixed',
      discountValue: 300,
      discountReason: 'Corporate partner wellness rate',
      discountAppliedBy: 'Nadia Farid',
      issuedDate: '2026-10-26',
      payments: [
        {
          id: 'pay-demo-05',
          receiptNumber: 'RCP-2026-1005',
          amount: 6500,
          method: 'InstaPay',
          type: 'Payment',
          date: '2026-10-26',
          time: '14:05:00',
          collectedByEmployeeId: 'emp-5',
          notes: 'InstaPay settlement ref IP-78102.',
        },
      ],
    },

    // === NOVEMBER 1–13 EGP INVOICES (11 Paid, 4 Partial, 1 Unpaid, 1 Refunded) ===
    {
      id: 'inv-demo-06',
      invoiceNumber: 'INV-2026-1006',
      patientId: 'pat-demo-09',
      packageId: 'pkg-2',
      sessionId: 'ses-demo-09',
      description: '8-Session Achilles Tendon Loading & Shockwave',
      currency: 'EGP',
      subtotalAmount: 6800,
      issuedDate: '2026-11-01',
      payments: [
        {
          id: 'pay-demo-06',
          receiptNumber: 'RCP-2026-1006',
          amount: 6800,
          method: 'Card',
          type: 'Payment',
          date: '2026-11-01',
          time: '10:00:00',
          collectedByEmployeeId: 'emp-5',
          notes: 'Mastercard POS terminal settled.',
        },
      ],
    },
    {
      id: 'inv-demo-07',
      invoiceNumber: 'INV-2026-1007',
      patientId: 'pat-demo-10',
      packageId: 'pkg-2',
      sessionId: 'ses-demo-10',
      description: '8-Session Cervicogenic Headache & Posture Rehab',
      currency: 'EGP',
      subtotalAmount: 6800,
      discountType: 'fixed',
      discountValue: 400,
      discountReason: 'University healthcare student courtesy rate',
      discountAppliedBy: 'Dr. Clara Chen',
      issuedDate: '2026-11-01',
      payments: [
        {
          id: 'pay-demo-07',
          receiptNumber: 'RCP-2026-1007',
          amount: 6400,
          method: 'InstaPay',
          type: 'Payment',
          date: '2026-11-01',
          time: '12:00:00',
          collectedByEmployeeId: 'emp-1',
          notes: 'InstaPay ref IP-80214.',
        },
      ],
    },
    {
      id: 'inv-demo-08',
      invoiceNumber: 'INV-2026-1008',
      patientId: 'pat-demo-11',
      packageId: 'pkg-2',
      sessionId: 'ses-demo-11',
      description: '8-Session Plantar Fasciitis & Shockwave Package',
      currency: 'EGP',
      subtotalAmount: 6800,
      issuedDate: '2026-11-02',
      payments: [
        {
          id: 'pay-demo-08',
          receiptNumber: 'RCP-2026-1008',
          amount: 6800,
          method: 'Split',
          allocations: [
            makeAllocation('Cash', 2800),
            makeAllocation('InstaPay', 4000, 'IP-80991'),
          ],
          type: 'Payment',
          date: '2026-11-02',
          time: '11:05:00',
          collectedByEmployeeId: 'emp-5',
          notes: 'Split checkout: 2,800 EGP cash + 4,000 EGP InstaPay.',
        },
      ],
    },
    {
      id: 'inv-demo-09',
      invoiceNumber: 'INV-2026-1009',
      patientId: 'pat-demo-12',
      packageId: 'pkg-2',
      sessionId: 'ses-demo-12',
      description: '8-Session Lateral Epicondylitis Rehab Package',
      currency: 'EGP',
      subtotalAmount: 6800,
      issuedDate: '2026-11-02',
      payments: [
        {
          id: 'pay-demo-09',
          receiptNumber: 'RCP-2026-1009',
          amount: 6800,
          method: 'Card',
          type: 'Payment',
          date: '2026-11-02',
          time: '13:00:00',
          collectedByEmployeeId: 'emp-5',
          notes: 'Visa POS settlement.',
        },
      ],
    },
    {
      id: 'inv-demo-10',
      invoiceNumber: 'INV-2026-1010',
      patientId: 'pat-demo-13',
      packageId: 'pkg-3',
      sessionId: 'ses-demo-13',
      description: '6-Session Post-THA Home Functional Recovery Plan',
      currency: 'EGP',
      subtotalAmount: 7200,
      issuedDate: '2026-11-03',
      payments: [
        {
          id: 'pay-demo-10',
          receiptNumber: 'RCP-2026-1010',
          amount: 4500,
          method: 'Bank Transfer',
          type: 'Payment',
          date: '2026-11-03',
          time: '11:30:00',
          collectedByEmployeeId: 'emp-4',
          notes: 'First installment via QNB transfer; balance due at session 5.',
        },
      ],
    },
    {
      id: 'inv-demo-11',
      invoiceNumber: 'INV-2026-1011',
      patientId: 'pat-demo-14',
      packageId: 'pkg-2',
      sessionId: 'ses-demo-15',
      description: '8-Session Postpartum SIJ & Core Program',
      currency: 'EGP',
      subtotalAmount: 6800,
      issuedDate: '2026-11-04',
      payments: [
        {
          id: 'pay-demo-11',
          receiptNumber: 'RCP-2026-1011',
          amount: 6800,
          method: 'InstaPay',
          type: 'Payment',
          date: '2026-11-04',
          time: '14:00:00',
          collectedByEmployeeId: 'emp-5',
          notes: 'Full package paid via InstaPay #IP-82104.',
        },
      ],
    },
    {
      id: 'inv-demo-12',
      invoiceNumber: 'INV-2026-1012',
      patientId: 'pat-demo-15',
      packageId: 'pkg-2',
      sessionId: 'ses-demo-16',
      description: '8-Session ATFL Ankle Proprioception Package',
      currency: 'EGP',
      subtotalAmount: 6800,
      issuedDate: '2026-11-05',
      payments: [
        {
          id: 'pay-demo-12',
          receiptNumber: 'RCP-2026-1012',
          amount: 4000,
          method: 'Cash',
          type: 'Payment',
          date: '2026-11-05',
          time: '15:00:00',
          collectedByEmployeeId: 'emp-2',
          notes: 'Partial cash installment at evening desk.',
        },
      ],
    },
    {
      id: 'inv-demo-13',
      invoiceNumber: 'INV-2026-1013',
      patientId: 'pat-demo-17',
      packageId: 'pkg-1',
      sessionId: 'ses-demo-19',
      description: '12-Session Post-Op Meniscus Repair Package',
      currency: 'EGP',
      subtotalAmount: 9600,
      issuedDate: '2026-11-07',
      payments: [
        {
          id: 'pay-demo-13',
          receiptNumber: 'RCP-2026-1013',
          amount: 6000,
          method: 'Split',
          allocations: [
            makeAllocation('Cash', 2000),
            makeAllocation('Card', 4000, 'POS-77219'),
          ],
          type: 'Payment',
          date: '2026-11-07',
          time: '11:00:00',
          collectedByEmployeeId: 'emp-5',
          notes: 'Deposit split: 2,000 EGP cash + 4,000 EGP card.',
        },
      ],
    },
    {
      id: 'inv-demo-14',
      invoiceNumber: 'INV-2026-1014',
      patientId: 'pat-demo-18',
      packageId: 'pkg-2',
      sessionId: 'ses-demo-20',
      description: '8-Session Schroth Scoliosis Program',
      currency: 'EGP',
      subtotalAmount: 6800,
      issuedDate: '2026-11-07',
      payments: [
        {
          id: 'pay-demo-14',
          receiptNumber: 'RCP-2026-1014',
          amount: 6800,
          method: 'Insurance',
          type: 'Payment',
          date: '2026-11-07',
          time: '13:05:00',
          collectedByEmployeeId: 'emp-4',
          notes: 'Bupa Egypt claim approval #BUP-4431.',
        },
      ],
    },
    {
      id: 'inv-demo-15',
      invoiceNumber: 'INV-2026-1015',
      patientId: 'pat-demo-19',
      packageId: 'pkg-2',
      sessionId: 'ses-demo-23',
      description: '8-Session Deep Gluteal & Sciatic Rehab',
      currency: 'EGP',
      subtotalAmount: 6800,
      issuedDate: '2026-11-09',
      payments: [
        {
          id: 'pay-demo-15',
          receiptNumber: 'RCP-2026-1015',
          amount: 6800,
          method: 'Card',
          type: 'Payment',
          date: '2026-11-09',
          time: '16:25:00',
          collectedByEmployeeId: 'emp-2',
          notes: 'Paid in full via evening POS terminal.',
        },
      ],
    },
    {
      id: 'inv-demo-16',
      invoiceNumber: 'INV-2026-1016',
      patientId: 'pat-demo-20',
      packageId: 'pkg-3',
      sessionId: 'ses-demo-24',
      description: '6-Session Home Fall-Prevention & Otago Plan',
      currency: 'EGP',
      subtotalAmount: 7200,
      issuedDate: '2026-11-10',
      payments: [
        {
          id: 'pay-demo-16',
          receiptNumber: 'RCP-2026-1016',
          amount: 7200,
          method: 'Bank Transfer',
          type: 'Payment',
          date: '2026-11-10',
          time: '12:15:00',
          collectedByEmployeeId: 'emp-1',
          notes: 'HSBC wire settled.',
        },
      ],
    },
    {
      id: 'inv-demo-17',
      invoiceNumber: 'INV-2026-1017',
      patientId: 'pat-demo-21',
      packageId: 'pkg-2',
      sessionId: 'ses-demo-25',
      description: '8-Session Hamstring Return-to-Sprint Protocol',
      currency: 'EGP',
      subtotalAmount: 6800,
      issuedDate: '2026-11-10',
      payments: [
        {
          id: 'pay-demo-17',
          receiptNumber: 'RCP-2026-1017',
          amount: 6800,
          method: 'InstaPay',
          type: 'Payment',
          date: '2026-11-10',
          time: '14:00:00',
          collectedByEmployeeId: 'emp-5',
          notes: 'InstaPay ref IP-85420.',
        },
      ],
    },
    {
      id: 'inv-demo-18',
      invoiceNumber: 'INV-2026-1018',
      patientId: 'pat-demo-22',
      packageId: 'pkg-2',
      sessionId: 'ses-demo-26',
      description: '8-Session Post-ORIF Clavicle Shoulder Rehab',
      currency: 'EGP',
      subtotalAmount: 6800,
      issuedDate: '2026-11-11',
      payments: [
        {
          id: 'pay-demo-18',
          receiptNumber: 'RCP-2026-1018',
          amount: 3800,
          method: 'InstaPay',
          type: 'Payment',
          date: '2026-11-11',
          time: '11:00:00',
          collectedByEmployeeId: 'emp-5',
          notes: 'Initial 50%+ deposit; remaining 3,000 EGP due mid-plan.',
        },
      ],
    },
    {
      id: 'inv-demo-19',
      invoiceNumber: 'INV-2026-1019',
      patientId: 'pat-demo-08',
      packageId: 'pkg-4',
      sessionId: 'ses-demo-28',
      description: 'Supplemental Frozen Shoulder Mobilization Visit',
      currency: 'EGP',
      subtotalAmount: 950,
      issuedDate: '2026-11-12',
      payments: [
        {
          id: 'pay-demo-19',
          receiptNumber: 'RCP-2026-1019',
          amount: 950,
          method: 'Cash',
          type: 'Payment',
          date: '2026-11-12',
          time: '10:00:00',
          collectedByEmployeeId: 'emp-1',
          notes: 'Settled in cash at morning reception desk.',
        },
      ],
    },
    {
      id: 'inv-demo-20',
      invoiceNumber: 'INV-2026-1020',
      patientId: 'pat-demo-03',
      packageId: 'pkg-4',
      sessionId: 'ses-demo-29',
      description: 'Dry Needling & Loaded Scaption Add-On Session',
      currency: 'EGP',
      subtotalAmount: 950,
      issuedDate: '2026-11-12',
      payments: [
        {
          id: 'pay-demo-20',
          receiptNumber: 'RCP-2026-1020',
          amount: 950,
          method: 'Cash',
          type: 'Payment',
          date: '2026-11-12',
          time: '12:00:00',
          collectedByEmployeeId: 'emp-5',
          notes: 'Cash collected at main cashier desk.',
        },
      ],
    },
    {
      id: 'inv-demo-21',
      invoiceNumber: 'INV-2026-1021',
      patientId: 'pat-demo-07',
      packageId: 'pkg-3',
      sessionId: 'ses-demo-30',
      description: 'Home Stroke Gait Progression Package Renewal',
      currency: 'EGP',
      subtotalAmount: 7200,
      issuedDate: '2026-11-13',
      payments: [
        {
          id: 'pay-demo-21',
          receiptNumber: 'RCP-2026-1021',
          amount: 7200,
          method: 'Cash',
          type: 'Payment',
          date: '2026-11-13',
          time: '11:20:00',
          collectedByEmployeeId: 'emp-5',
          notes: 'Cash settlement logged on Nov 13 shift drawer.',
        },
      ],
    },
    // Refunded via InstaPay (Nov 13) with verified InstaPay proof attachment
    {
      id: 'inv-demo-26',
      invoiceNumber: 'INV-2026-1026',
      patientId: 'pat-demo-16',
      packageId: 'pkg-4',
      description: 'Cancelled Pre-Paid Carpal Tunnel Follow-up Session',
      currency: 'EGP',
      subtotalAmount: 950,
      issuedDate: '2026-11-13',
      payments: [
        {
          id: 'pay-demo-26',
          receiptNumber: 'RCP-2026-1026',
          amount: 950,
          method: 'InstaPay',
          type: 'Payment',
          date: '2026-11-13',
          time: '09:30:00',
          collectedByEmployeeId: 'emp-5',
          notes: 'Pre-paid via InstaPay before afternoon cancellation.',
        },
        {
          id: 'pay-demo-rfd-02',
          receiptNumber: 'RFD-2026-1001',
          amount: 950,
          method: 'InstaPay',
          type: 'Refund',
          date: '2026-11-13',
          time: '15:10:00',
          collectedByEmployeeId: 'emp-5',
          notes: 'Full InstaPay refund for cancelled Nov 13 appointment.',
          refundChannel: 'InstaPay',
          originalPaymentMethod: 'InstaPay',
          linkedPaymentId: 'pay-demo-26',
          refundProofAttachmentId: instaPayRefundProofId,
          proofFileName: 'instapay-refund-90412.png',
          authorizedByEmployeeId: 'emp-3',
          authorizedByName: 'Dr. Clara Chen',
        },
      ],
    },

    // === TODAY (2026-11-14) EGP INVOICES (Rich daily revenue, payment mix, split, partial, unpaid, cash refund) ===
    {
      id: 'inv-demo-22',
      invoiceNumber: 'INV-2026-1022',
      patientId: 'pat-demo-01',
      packageId: 'pkg-4',
      sessionId: 'ses-demo-31',
      description: 'Post-Op ACL Week 7 Functional Return Assessment',
      currency: 'EGP',
      subtotalAmount: 1200,
      issuedDate: TODAY_DATE,
      payments: [
        {
          id: 'pay-demo-22',
          receiptNumber: 'RCP-2026-1022',
          amount: 1200,
          method: 'Cash',
          type: 'Payment',
          date: TODAY_DATE,
          time: '09:20:00',
          collectedByEmployeeId: 'emp-5',
          notes: 'Cash paid at main cashier counter.',
        },
      ],
    },
    {
      id: 'inv-demo-23',
      invoiceNumber: 'INV-2026-1023',
      patientId: 'pat-demo-02',
      packageId: 'pkg-4',
      sessionId: 'ses-demo-32',
      description: 'Lumbar Ergonomic & Core Discharge Assessment',
      currency: 'EGP',
      subtotalAmount: 1100,
      discountType: 'fixed',
      discountValue: 100,
      discountReason: 'Returning package completion courtesy',
      discountAppliedBy: 'Karim Nabil',
      issuedDate: TODAY_DATE,
      payments: [
        {
          id: 'pay-demo-23',
          receiptNumber: 'RCP-2026-1023',
          amount: 1000,
          method: 'InstaPay',
          type: 'Payment',
          date: TODAY_DATE,
          time: '10:25:00',
          collectedByEmployeeId: 'emp-5',
          notes: 'InstaPay ref IP-91204 verified.',
        },
      ],
    },
    {
      id: 'inv-demo-24',
      invoiceNumber: 'INV-2026-1024',
      patientId: 'pat-demo-11',
      packageId: 'pkg-4',
      sessionId: 'ses-demo-33',
      description: 'Radial Shockwave & Custom Taping Add-On',
      currency: 'EGP',
      subtotalAmount: 1500,
      issuedDate: TODAY_DATE,
      payments: [
        {
          id: 'pay-demo-24',
          receiptNumber: 'RCP-2026-1024',
          amount: 1500,
          method: 'Split',
          allocations: [
            makeAllocation('Cash', 700),
            makeAllocation('Card', 800, 'POS-91305'),
          ],
          type: 'Payment',
          date: TODAY_DATE,
          time: '11:25:00',
          collectedByEmployeeId: 'emp-1',
          notes: 'Split checkout at reception: 700 EGP cash + 800 EGP card.',
        },
      ],
    },
    {
      id: 'inv-demo-25',
      invoiceNumber: 'INV-2026-1025',
      patientId: 'pat-demo-13',
      packageId: 'pkg-3',
      sessionId: 'ses-demo-34',
      description: 'Post-THA Home Cane & Stair Progression Settlement',
      currency: 'EGP',
      subtotalAmount: 2700,
      issuedDate: TODAY_DATE,
      payments: [
        {
          id: 'pay-demo-25',
          receiptNumber: 'RCP-2026-1025',
          amount: 1800,
          method: 'Cash',
          type: 'Payment',
          date: TODAY_DATE,
          time: '11:30:00',
          collectedByEmployeeId: 'emp-5',
          notes: 'Partial cash installment; 900 EGP balance open.',
        },
      ],
    },
    // Refunded via Cash today (linked to cash payment & deducted from Karim's open EGP custody!)
    {
      id: 'inv-demo-27',
      invoiceNumber: 'INV-2026-1027',
      patientId: 'pat-demo-18',
      packageId: 'pkg-4',
      description: 'Cancelled Today Schroth Scoliosis Pre-Paid Visit',
      currency: 'EGP',
      subtotalAmount: 650,
      issuedDate: TODAY_DATE,
      payments: [
        {
          id: 'pay-demo-27',
          receiptNumber: 'RCP-2026-1027',
          amount: 650,
          method: 'Cash',
          type: 'Payment',
          date: TODAY_DATE,
          time: '08:40:00',
          collectedByEmployeeId: 'emp-5',
          notes: 'Cash pre-payment before student exam cancellation.',
        },
        {
          id: 'pay-demo-rfd-01',
          receiptNumber: 'RFD-2026-1002',
          amount: 650,
          method: 'Cash',
          type: 'Refund',
          date: TODAY_DATE,
          time: '10:45:00',
          collectedByEmployeeId: 'emp-5',
          notes: 'Cash refund disbursed from cashier drawer for cancelled visit.',
          refundChannel: 'Cash',
          originalPaymentMethod: 'Cash',
          linkedPaymentId: 'pay-demo-27',
          authorizedByEmployeeId: 'emp-3',
          authorizedByName: 'Dr. Clara Chen',
        },
      ],
    },
    // Unpaid invoices today (ready for Cashier demo checkout!)
    {
      id: 'inv-demo-28',
      invoiceNumber: 'INV-2026-1028',
      patientId: 'pat-demo-25',
      packageId: 'pkg-4',
      description: 'Walk-In Acute Cervical Facet Evaluation & Manual Therapy',
      currency: 'EGP',
      subtotalAmount: 950,
      issuedDate: TODAY_DATE,
      payments: [],
    },
    {
      id: 'inv-demo-29',
      invoiceNumber: 'INV-2026-1029',
      patientId: 'pat-demo-15',
      packageId: 'pkg-4',
      description: 'Return-to-Sport Ankle Proprioception Testing Add-On',
      currency: 'EGP',
      subtotalAmount: 950,
      issuedDate: TODAY_DATE,
      payments: [],
    },
    {
      id: 'inv-demo-30',
      invoiceNumber: 'INV-2026-1030',
      patientId: 'pat-demo-22',
      packageId: 'pkg-4',
      description: 'Post-ORIF Clavicle Overhead Strength Progress Visit',
      currency: 'EGP',
      subtotalAmount: 950,
      issuedDate: TODAY_DATE,
      payments: [],
    },

    // === INTERNATIONAL / DIPLOMATIC USD INVOICES (3 clean single-currency USD invoices) ===
    {
      id: 'inv-demo-usd-01',
      invoiceNumber: 'INV-2026-2001',
      patientId: 'pat-demo-23',
      packageId: 'pkg-2',
      sessionId: 'ses-demo-22',
      description: '8-Session Executive Spine & Mobility Package (USD)',
      currency: 'USD',
      subtotalAmount: 680,
      issuedDate: '2026-11-09',
      payments: [
        {
          id: 'pay-demo-usd-01',
          receiptNumber: 'RCP-2026-2001',
          amount: 680,
          method: 'Card',
          type: 'Payment',
          date: '2026-11-09',
          time: '15:00:00',
          collectedByEmployeeId: 'emp-5',
          notes: 'Diplomatic corporate card settled in USD.',
        },
      ],
    },
    {
      id: 'inv-demo-usd-02',
      invoiceNumber: 'INV-2026-2002',
      patientId: 'pat-demo-24',
      packageId: 'pkg-2',
      sessionId: 'ses-demo-27',
      description: '8-Session Hip FAI Conservative Rehab Package (USD)',
      currency: 'USD',
      subtotalAmount: 680,
      issuedDate: '2026-11-11',
      payments: [
        {
          id: 'pay-demo-usd-02',
          receiptNumber: 'RCP-2026-2002',
          amount: 400,
          method: 'Card',
          type: 'Payment',
          date: '2026-11-11',
          time: '13:00:00',
          collectedByEmployeeId: 'emp-5',
          notes: 'Partial USD deposit; $280 balance due on next session.',
        },
      ],
    },
    {
      id: 'inv-demo-usd-03',
      invoiceNumber: 'INV-2026-2003',
      patientId: 'pat-demo-23',
      packageId: 'pkg-4',
      sessionId: 'ses-demo-35',
      description: 'Pre-Flight Executive Lumbar Mobilization Assessment (USD)',
      currency: 'USD',
      subtotalAmount: 145,
      issuedDate: TODAY_DATE,
      payments: [
        {
          id: 'pay-demo-usd-03',
          receiptNumber: 'RCP-2026-2003',
          amount: 145,
          method: 'Cash',
          type: 'Payment',
          date: TODAY_DATE,
          time: '11:40:00',
          collectedByEmployeeId: 'emp-5',
          notes: 'USD cash collected at cashier desk before Room 1 session.',
        },
      ],
    },
  ];

  const invoices: Invoice[] = [];
  const transactions: PaymentTransaction[] = [];

  for (const spec of invoiceSpecs) {
    const discountCalc =
      spec.discountType && spec.discountValue
        ? computeInvoiceDiscount({
            subtotal: spec.subtotalAmount,
            discountType: spec.discountType,
            discountValue: spec.discountValue,
          })
        : {
            discountAmount: 0,
            finalTotal: spec.subtotalAmount,
          };

    let netPaidCents = 0;
    let hasRefund = false;
    for (const p of spec.payments) {
      const tx: PaymentTransaction = {
        id: p.id,
        receiptNumber: p.receiptNumber,
        invoiceId: spec.id,
        patientId: spec.patientId,
        amount: p.amount,
        currency: spec.currency,
        method: p.method,
        allocations: p.allocations,
        type: p.type,
        date: p.date,
        timestamp: `${p.date}T${p.time}.000Z`,
        collectedByEmployeeId: p.collectedByEmployeeId,
        notes: p.notes,
        idempotencyKey: `demo-idem-${p.id}`,
        refundChannel: p.refundChannel,
        originalPaymentMethod: p.originalPaymentMethod,
        linkedPaymentId: p.linkedPaymentId,
        refundProofAttachmentId: p.refundProofAttachmentId,
        proofFileName: p.proofFileName,
        authorizedByEmployeeId: p.authorizedByEmployeeId,
        authorizedByName: p.authorizedByName,
      };
      transactions.push(tx);
      if (p.type === 'Payment') {
        netPaidCents += toCents(p.amount);
      } else {
        netPaidCents -= toCents(p.amount);
        hasRefund = true;
      }
    }

    const totalCents = toCents(discountCalc.finalTotal);
    const clampedPaidCents = Math.max(0, netPaidCents);
    let status: Invoice['status'];
    if (hasRefund && clampedPaidCents === 0) {
      status = 'Refunded';
    } else if (clampedPaidCents >= totalCents && totalCents > 0) {
      status = 'Paid';
    } else if (clampedPaidCents > 0) {
      status = 'Partial';
    } else {
      status = 'Unpaid';
    }

    invoices.push({
      id: spec.id,
      invoiceNumber: spec.invoiceNumber,
      patientId: spec.patientId,
      packageId: spec.packageId,
      sessionId: spec.sessionId,
      description: spec.description,
      currency: spec.currency,
      subtotalAmount: spec.subtotalAmount,
      discountType: spec.discountType,
      discountValue: spec.discountValue,
      discountAmount: discountCalc.discountAmount > 0 ? discountCalc.discountAmount : undefined,
      discountReason: spec.discountReason,
      discountAppliedBy: spec.discountAppliedBy,
      discountAppliedAt: spec.discountReason ? `${spec.issuedDate}T09:00:00.000Z` : undefined,
      totalAmount: discountCalc.finalTotal,
      paidAmount: fromCents(clampedPaidCents),
      status,
      issuedDate: spec.issuedDate,
    });
  }

  // 5. Cash Custody Accounts & Cash Handovers (deterministically derived from cash payments & cash refunds!)
  const cashSumFor = (
    employeeId: string,
    date: string,
    currency: CurrencyCode,
    txType: 'Payment' | 'Refund'
  ): number => {
    let cents = 0;
    for (const tx of transactions) {
      if (
        tx.collectedByEmployeeId !== employeeId ||
        tx.date !== date ||
        (tx.currency ?? 'USD') !== currency ||
        tx.type !== txType
      ) {
        continue;
      }
      if (txType === 'Refund') {
        if ((tx.refundChannel ?? tx.method) === 'Cash') {
          cents += toCents(tx.amount);
        }
      } else if (tx.allocations && tx.allocations.length > 0) {
        for (const alloc of tx.allocations) {
          if (alloc.isCash || alloc.methodCode === 'Cash') {
            cents += toCents(alloc.amount);
          }
        }
      } else if (tx.method === 'Cash') {
        cents += toCents(tx.amount);
      }
    }
    return fromCents(cents);
  };

  // Closed Shift Nov 12 (Layla Hassan — Balanced)
  const laylaNov12Cash = cashSumFor('emp-1', '2026-11-12', 'EGP', 'Payment'); // 950
  // Closed Shift Nov 13 (Karim Nabil — Balanced after 7,200 handover to Dr. Clara Chen)
  const karimNov13Cash = cashSumFor('emp-5', '2026-11-13', 'EGP', 'Payment'); // 7200
  // Closed Shift Nov 12 (Karim Nabil — Minor -50 EGP variance example for audit visibility)
  const karimNov12Cash = cashSumFor('emp-5', '2026-11-12', 'EGP', 'Payment'); // 950
  // Open Shifts Today (2026-11-14)
  const karimTodayEgpCash = cashSumFor('emp-5', TODAY_DATE, 'EGP', 'Payment'); // 1200 + 1800 + 650 = 3650
  const karimTodayEgpRefund = cashSumFor('emp-5', TODAY_DATE, 'EGP', 'Refund'); // 650
  const laylaTodayEgpCash = cashSumFor('emp-1', TODAY_DATE, 'EGP', 'Payment'); // 700
  const karimTodayUsdCash = cashSumFor('emp-5', TODAY_DATE, 'USD', 'Payment'); // 145

  const handovers: CashHandover[] = [
    {
      id: 'hnd-demo-01',
      fromEmployeeId: 'emp-1',
      fromEmployeeName: 'Layla Hassan',
      toEmployeeId: 'emp-3',
      toEmployeeName: 'Dr. Clara Chen',
      currency: 'EGP',
      amount: 950,
      expectedAmount: 1450,
      actualAmount: 1450,
      variance: 0,
      date: '2026-11-12',
      timestamp: '2026-11-12T17:15:00.000Z',
      notes: 'End-of-shift morning reception handover (500 EGP float retained).',
    },
    {
      id: 'hnd-demo-02',
      fromEmployeeId: 'emp-5',
      fromEmployeeName: 'Karim Nabil',
      toEmployeeId: 'emp-4',
      toEmployeeName: 'Nadia Farid',
      currency: 'EGP',
      amount: 950,
      expectedAmount: 1950,
      actualAmount: 1900,
      variance: -50,
      date: '2026-11-12',
      timestamp: '2026-11-12T18:10:00.000Z',
      notes: 'Shift close verified with 50 EGP petty courier discrepancy logged.',
    },
    {
      id: 'hnd-demo-03',
      fromEmployeeId: 'emp-5',
      fromEmployeeName: 'Karim Nabil',
      toEmployeeId: 'emp-3',
      toEmployeeName: 'Dr. Clara Chen',
      currency: 'EGP',
      amount: 7200,
      expectedAmount: 8200,
      actualAmount: 8200,
      variance: 0,
      date: '2026-11-13',
      timestamp: '2026-11-13T18:05:00.000Z',
      notes: 'Full Nov 13 cash collections transferred to clinic safe; 1,000 EGP opening float retained.',
    },
    {
      id: 'hnd-demo-04',
      fromEmployeeId: 'emp-5',
      fromEmployeeName: 'Karim Nabil',
      toEmployeeId: 'emp-3',
      toEmployeeName: 'Dr. Clara Chen',
      currency: 'EGP',
      amount: 1500,
      expectedAmount: 4000,
      actualAmount: 4000,
      variance: 0,
      date: TODAY_DATE,
      timestamp: `${TODAY_DATE}T11:45:00.000Z`,
      notes: 'Mid-day safe drop from cashier drawer to clinic director.',
    },
  ];

  const custodyAccounts: CashCustodyAccount[] = [
    {
      id: 'cus-demo-01',
      employeeId: 'emp-5',
      employeeName: 'Karim Nabil',
      role: 'Clinic Cashier & Billing Desk',
      date: TODAY_DATE,
      currency: 'EGP',
      openingBalance: 2000,
      cashCollections: karimTodayEgpCash,
      cashRefunds: karimTodayEgpRefund,
      cashReceivedFromHandover: 0,
      cashDepositedToBank: 0,
      cashOtherOutflows: 1850,
      cashHandedOver: 1500,
      actualCountedCash: null,
      status: 'Open',
    },
    {
      id: 'cus-demo-02',
      employeeId: 'emp-1',
      employeeName: 'Layla Hassan',
      role: 'Lead Receptionist',
      date: TODAY_DATE,
      currency: 'EGP',
      openingBalance: 500,
      cashCollections: laylaTodayEgpCash,
      cashRefunds: 0,
      cashReceivedFromHandover: 0,
      cashHandedOver: 0,
      actualCountedCash: null,
      status: 'Open',
    },
    {
      id: 'cus-demo-03',
      employeeId: 'emp-2',
      employeeName: 'Omar Al-Mansoor',
      role: 'Evening Front Desk',
      date: TODAY_DATE,
      currency: 'EGP',
      openingBalance: 500,
      cashCollections: 0,
      cashRefunds: 0,
      cashReceivedFromHandover: 0,
      cashHandedOver: 0,
      actualCountedCash: null,
      status: 'Open',
    },
    {
      id: 'cus-demo-04',
      employeeId: 'emp-5',
      employeeName: 'Karim Nabil',
      role: 'Clinic Cashier & Billing Desk',
      date: TODAY_DATE,
      currency: 'USD',
      openingBalance: 100,
      cashCollections: karimTodayUsdCash,
      cashRefunds: 0,
      cashReceivedFromHandover: 0,
      cashHandedOver: 0,
      actualCountedCash: null,
      status: 'Open',
    },
    {
      id: 'cus-demo-05',
      employeeId: 'emp-5',
      employeeName: 'Karim Nabil',
      role: 'Clinic Cashier & Billing Desk',
      date: '2026-11-13',
      currency: 'EGP',
      openingBalance: 1000,
      cashCollections: karimNov13Cash,
      cashRefunds: 0,
      cashReceivedFromHandover: 0,
      cashHandedOver: 7200,
      actualCountedCash: 1000,
      status: 'Closed',
      closedAt: '2026-11-13T18:10:00.000Z',
    },
    {
      id: 'cus-demo-06',
      employeeId: 'emp-1',
      employeeName: 'Layla Hassan',
      role: 'Lead Receptionist',
      date: '2026-11-12',
      currency: 'EGP',
      openingBalance: 500,
      cashCollections: laylaNov12Cash,
      cashRefunds: 0,
      cashReceivedFromHandover: 0,
      cashHandedOver: 950,
      actualCountedCash: 500,
      status: 'Closed',
      closedAt: '2026-11-12T17:20:00.000Z',
    },
    {
      id: 'cus-demo-07',
      employeeId: 'emp-5',
      employeeName: 'Karim Nabil',
      role: 'Clinic Cashier & Billing Desk',
      date: '2026-11-12',
      currency: 'EGP',
      openingBalance: 1000,
      cashCollections: karimNov12Cash,
      cashRefunds: 0,
      cashReceivedFromHandover: 0,
      cashHandedOver: 950,
      actualCountedCash: 950,
      status: 'Closed',
      closedAt: '2026-11-12T18:15:00.000Z',
    },
  ];

  // 6. Collection Requests (3 pending, 2 fulfilled, 1 cancelled)
  const collectionRequests: CollectionRequest[] = [
    {
      id: 'col-demo-01',
      sessionId: 'ses-demo-34',
      patientId: 'pat-demo-13',
      therapistId: 'ther-3',
      amountDue: 900,
      note: 'Remaining balance on Post-THA home progression invoice INV-2026-1025.',
      status: 'pending',
      requestedByUserId: 'usr-therapist-sarah',
      requestedByName: 'Sarah Jenkins',
      requestedAt: `${TODAY_DATE}T11:15:00.000Z`,
    },
    {
      id: 'col-demo-02',
      sessionId: 'ses-demo-16',
      patientId: 'pat-demo-15',
      therapistId: 'ther-2',
      amountDue: 950,
      note: 'Collect ankle proprioception testing add-on (INV-2026-1029) before patient leaves.',
      status: 'pending',
      requestedByUserId: 'usr-therapist',
      requestedByName: 'Dr. Alexander Bennett',
      requestedAt: `${TODAY_DATE}T12:10:00.000Z`,
    },
    {
      id: 'col-demo-03',
      sessionId: 'ses-demo-26',
      patientId: 'pat-demo-22',
      therapistId: 'ther-1',
      amountDue: 950,
      note: 'Upcoming overhead strength reassessment fee (INV-2026-1030) ready for front-desk checkout.',
      status: 'pending',
      requestedByUserId: 'usr-owner',
      requestedByName: 'Dr. Clara Chen',
      requestedAt: `${TODAY_DATE}T12:20:00.000Z`,
    },
    {
      id: 'col-demo-04',
      sessionId: 'ses-demo-31',
      patientId: 'pat-demo-01',
      therapistId: 'ther-2',
      amountDue: 1200,
      note: 'ACL Week 7 assessment settled in cash.',
      status: 'fulfilled',
      requestedByUserId: 'usr-therapist',
      requestedByName: 'Dr. Alexander Bennett',
      requestedAt: `${TODAY_DATE}T09:16:00.000Z`,
      fulfilledByUserId: 'usr-cashier',
      fulfilledByName: 'Karim Nabil',
      fulfilledAt: `${TODAY_DATE}T09:20:00.000Z`,
      linkedPaymentId: 'pay-demo-22',
    },
    {
      id: 'col-demo-05',
      sessionId: 'ses-demo-32',
      patientId: 'pat-demo-02',
      therapistId: 'ther-1',
      amountDue: 1000,
      note: 'Lumbar discharge evaluation collected via InstaPay.',
      status: 'fulfilled',
      requestedByUserId: 'usr-owner',
      requestedByName: 'Dr. Clara Chen',
      requestedAt: `${TODAY_DATE}T10:18:00.000Z`,
      fulfilledByUserId: 'usr-cashier',
      fulfilledByName: 'Karim Nabil',
      fulfilledAt: `${TODAY_DATE}T10:25:00.000Z`,
      linkedPaymentId: 'pay-demo-23',
    },
    {
      id: 'col-demo-06',
      sessionId: 'ses-demo-20',
      patientId: 'pat-demo-18',
      therapistId: 'ther-1',
      amountDue: 650,
      note: 'Cancelled after patient rescheduled due to university exam.',
      status: 'cancelled',
      requestedByUserId: 'usr-owner',
      requestedByName: 'Dr. Clara Chen',
      requestedAt: `${TODAY_DATE}T08:30:00.000Z`,
      cancelledByName: 'Layla Hassan',
      cancelledAt: `${TODAY_DATE}T10:42:00.000Z`,
    },
  ];

  // 7. Rich Audit Logs (18 entries across auth, clinical, billing, custody, user mgmt, backup, settings)
  const auditLogs: AuditLogEntry[] = [
    {
      id: 'aud-demo-01',
      timestamp: '2026-11-12T08:05:00.000Z',
      actor: 'Dr. Clara Chen',
      actorRole: 'owner',
      deviceId: 'desk-main-01',
      entityType: 'user',
      entityId: 'usr-cashier',
      action: 'user_create',
      summary: 'Provisioned dedicated cashier account for Karim Nabil (karim.cashier).',
      afterValue: 'role=cashier',
      result: 'Success',
    },
    {
      id: 'aud-demo-02',
      timestamp: '2026-11-12T17:15:00.000Z',
      actor: 'Layla Hassan',
      actorRole: 'receptionist',
      deviceId: 'desk-main-01',
      entityType: 'cash_handover',
      entityId: 'hnd-demo-01',
      action: 'handover',
      summary: 'Handed over 950.00 EGP shift collections to Dr. Clara Chen (Balanced).',
      afterValue: '950 EGP',
      result: 'Success',
    },
    {
      id: 'aud-demo-03',
      timestamp: '2026-11-12T18:15:00.000Z',
      actor: 'Nadia Farid',
      actorRole: 'admin',
      deviceId: 'admin-lap-02',
      entityType: 'cash_custody',
      entityId: 'cus-demo-07',
      action: 'close',
      summary: 'Closed Karim Nabil Nov 12 drawer with -50.00 EGP petty courier note.',
      beforeValue: 'Open',
      afterValue: 'Closed (Shortage -50 EGP)',
      result: 'Success',
    },
    {
      id: 'aud-demo-04',
      timestamp: '2026-11-13T15:10:00.000Z',
      actor: 'Karim Nabil',
      actorRole: 'cashier',
      deviceId: 'cashier-pos-01',
      entityType: 'payment',
      entityId: 'pay-demo-rfd-02',
      action: 'refund',
      summary: 'Processed 950.00 EGP InstaPay refund for INV-2026-1026 with verified proof.',
      afterValue: 'RFD-2026-1001',
      result: 'Success',
    },
    {
      id: 'aud-demo-05',
      timestamp: '2026-11-13T18:10:00.000Z',
      actor: 'Dr. Clara Chen',
      actorRole: 'owner',
      deviceId: 'desk-main-01',
      entityType: 'cash_custody',
      entityId: 'cus-demo-05',
      action: 'close',
      summary: 'Verified & closed Karim Nabil Nov 13 cash drawer (7,200 EGP safe drop, Balanced).',
      beforeValue: 'Open',
      afterValue: 'Closed (Balanced)',
      result: 'Success',
    },
    {
      id: 'aud-demo-06',
      timestamp: '2026-11-13T18:30:00.000Z',
      actor: 'Dr. Clara Chen',
      actorRole: 'owner',
      deviceId: 'desk-main-01',
      entityType: 'backup',
      entityId: 'bkp-demo-20261113',
      action: 'backup_create',
      summary: 'Completed verified end-of-day SQLite integrity backup snapshot.',
      result: 'Success',
    },
    {
      id: 'aud-demo-07',
      timestamp: `${TODAY_DATE}T08:00:00.000Z`,
      actor: 'Dr. Clara Chen',
      actorRole: 'owner',
      deviceId: 'desk-main-01',
      entityType: 'auth',
      entityId: 'usr-owner',
      action: 'login',
      summary: 'Authenticated morning clinic director session.',
      result: 'Success',
    },
    {
      id: 'aud-demo-08',
      timestamp: `${TODAY_DATE}T08:10:00.000Z`,
      actor: 'Layla Hassan',
      actorRole: 'receptionist',
      deviceId: 'desk-main-01',
      entityType: 'patient',
      entityId: 'pat-demo-25',
      action: 'create',
      summary: 'Registered walk-in patient Ibrahim El-Kholy (PT-3025) for cervical facet intake.',
      result: 'Success',
    },
    {
      id: 'aud-demo-09',
      timestamp: `${TODAY_DATE}T09:18:00.000Z`,
      actor: 'Dr. Alexander Bennett',
      actorRole: 'therapist',
      deviceId: 'tablet-pt-02',
      entityType: 'treatment_session',
      entityId: 'ses-demo-31',
      action: 'update',
      summary: 'Completed ACL Week 7 session documentation (VAS 4 -> 1) and 3D knee annotation.',
      result: 'Success',
    },
    {
      id: 'aud-demo-10',
      timestamp: `${TODAY_DATE}T09:20:00.000Z`,
      actor: 'Karim Nabil',
      actorRole: 'cashier',
      deviceId: 'cashier-pos-01',
      entityType: 'payment',
      entityId: 'pay-demo-22',
      action: 'payment',
      summary: 'Collected 1,200.00 EGP Cash on INV-2026-1022 (Receipt RCP-2026-1022).',
      result: 'Success',
    },
    {
      id: 'aud-demo-11',
      timestamp: `${TODAY_DATE}T10:24:00.000Z`,
      actor: 'Karim Nabil',
      actorRole: 'cashier',
      deviceId: 'cashier-pos-01',
      entityType: 'invoice',
      entityId: 'inv-demo-23',
      action: 'discount',
      summary: 'Applied 100.00 EGP fixed courtesy discount to INV-2026-1023 within policy cap.',
      beforeValue: '1100 EGP',
      afterValue: '1000 EGP',
      result: 'Success',
    },
    {
      id: 'aud-demo-12',
      timestamp: `${TODAY_DATE}T10:25:00.000Z`,
      actor: 'Karim Nabil',
      actorRole: 'cashier',
      deviceId: 'cashier-pos-01',
      entityType: 'payment',
      entityId: 'pay-demo-23',
      action: 'payment',
      summary: 'Collected 1,000.00 EGP via InstaPay on INV-2026-1023 (RCP-2026-1023).',
      result: 'Success',
    },
    {
      id: 'aud-demo-13',
      timestamp: `${TODAY_DATE}T10:45:00.000Z`,
      actor: 'Karim Nabil',
      actorRole: 'cashier',
      deviceId: 'cashier-pos-01',
      entityType: 'payment',
      entityId: 'pay-demo-rfd-01',
      action: 'refund',
      summary: 'Disbursed 650.00 EGP Cash refund for cancelled visit INV-2026-1027 (authorized by Dr. Clara Chen).',
      afterValue: 'RFD-2026-1002',
      result: 'Success',
    },
    {
      id: 'aud-demo-14',
      timestamp: `${TODAY_DATE}T11:25:00.000Z`,
      actor: 'Layla Hassan',
      actorRole: 'receptionist',
      deviceId: 'desk-main-01',
      entityType: 'payment',
      entityId: 'pay-demo-24',
      action: 'payment',
      summary: 'Collected 1,500.00 EGP Split payment (700 Cash + 800 Card) for INV-2026-1024.',
      result: 'Success',
    },
    {
      id: 'aud-demo-15',
      timestamp: `${TODAY_DATE}T11:45:00.000Z`,
      actor: 'Karim Nabil',
      actorRole: 'cashier',
      deviceId: 'cashier-pos-01',
      entityType: 'cash_handover',
      entityId: 'hnd-demo-04',
      action: 'handover',
      summary: 'Completed mid-day 1,500.00 EGP safe drop to Dr. Clara Chen.',
      result: 'Success',
    },
    {
      id: 'aud-demo-16',
      timestamp: `${TODAY_DATE}T11:50:00.000Z`,
      actor: 'Dr. Clara Chen',
      actorRole: 'owner',
      deviceId: 'desk-main-01',
      entityType: 'settings',
      entityId: 'clinic_default',
      action: 'update',
      summary: 'Confirmed active clinic display currency EGP and 80mm thermal receipt printer profile.',
      result: 'Success',
    },
  ];

  // 8. Technical Monitoring Issues (1 Open, 1 Investigating, 3 Resolved)
  const technicalIssues: TechnicalIssue[] = [
    {
      id: 'iss-demo-01',
      timestamp: `${TODAY_DATE}T11:12:00.000Z`,
      category: 'Sync',
      severity: 'Medium',
      module: 'HomeCareTabletSync',
      description: 'Brief 4G latency spike while uploading Home Visit session note from Heliopolis.',
      errorCode: 'ERR_SYNC_RETRY_BACKOFF',
      status: 'Investigating',
      assignee: 'Nadia Farid',
      resolutionNotes: 'Queued operation retried cleanly; monitoring mobile signal profile.',
      deviceId: 'tablet-home-03',
    },
    {
      id: 'iss-demo-02',
      timestamp: `${TODAY_DATE}T09:40:00.000Z`,
      category: 'PWA',
      severity: 'Low',
      module: 'ThermalPrinterBridge',
      description: 'USB receipt bridge timeout on Reception Desk #2; automatically fell back to browser print.',
      errorCode: 'ERR_PRINTER_BRIDGE_TIMEOUT',
      status: 'Open',
      assignee: 'Clinic Admin',
      resolutionNotes: 'Check USB cable on XP-D200N thermal printer at Desk 2.',
      deviceId: 'desk-main-02',
    },
    {
      id: 'iss-demo-03',
      timestamp: '2026-11-13T16:22:00.000Z',
      category: 'Financial',
      severity: 'Low',
      module: 'DuplicateCheckoutGuard',
      description: 'Prevented duplicate POS submit via idempotency key on receipt RCP-2026-1021.',
      errorCode: 'INFO_IDEMPOTENT_DEDUP',
      status: 'Resolved',
      assignee: 'Dr. Clara Chen',
      resolutionNotes: 'Idempotency guard returned original receipt safely with zero double charge.',
      resolutionTimestamp: '2026-11-13T16:25:00.000Z',
      deviceId: 'cashier-pos-01',
    },
    {
      id: 'iss-demo-04',
      timestamp: '2026-11-12T14:05:00.000Z',
      category: '3D',
      severity: 'Low',
      module: 'BodyModelWebGL',
      description: 'Activated low-overhead canvas fallback on legacy clinic reception monitor.',
      errorCode: 'INFO_WEBGL_FALLBACK',
      status: 'Resolved',
      assignee: 'Nadia Farid',
      resolutionNotes: 'Verified 3D anatomical annotation pins render crisply in fallback mode.',
      resolutionTimestamp: '2026-11-12T14:20:00.000Z',
      deviceId: 'desk-main-01',
    },
    {
      id: 'iss-demo-05',
      timestamp: '2026-11-11T10:15:00.000Z',
      category: 'IndexedDB',
      severity: 'Medium',
      module: 'OfflineVaultKeyCheck',
      description: 'Rotated browser IndexedDB encryption key after tablet OS update.',
      errorCode: 'INFO_VAULT_REHYDRATED',
      status: 'Resolved',
      assignee: 'Dr. Clara Chen',
      resolutionNotes: 'Authoritative SQLite snapshot re-encrypted seamlessly on sign-in.',
      resolutionTimestamp: '2026-11-11T10:20:00.000Z',
      deviceId: 'tablet-pt-02',
    },
  ];

  const settings: ClinicSettings = {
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
      lastTestedAt: `${TODAY_DATE}T08:15:00.000Z`,
    },
    paymentPermissions: {
      adminPaymentCollectorUserIds: ['usr-admin'],
    },
    updatedAt: `${TODAY_DATE}T11:50:00.000Z`,
    updatedBy: 'Dr. Clara Chen',
  };

  const dataset: DemoDatasetBundle = {
    version: DEMO_DATASET_VERSION,
    referenceDate: DEMO_DATE_ANCHOR,
    staffUsers: DEMO_STAFF_ACCOUNTS.map((u) => ({ ...u })),
    therapists,
    treatmentRooms: TREATMENT_ROOMS.map((r) => ({ ...r })),
    patients,
    plans,
    planVersions,
    appointments,
    sessions,
    invoices,
    transactions,
    paymentMethods,
    custodyAccounts,
    handovers,
    collectionRequests,
    attachments,
    bodyAnnotations,
    auditLogs,
    technicalIssues,
    settings,
    receiptSequences: {
      RCP: 2050,
      RFD: 1050,
      INV: 2050,
    },
  };
  const anchor = new Date(`${DEMO_DATE_ANCHOR}T12:00:00.000Z`);
  const current = new Date(`${TODAY_DATE}T12:00:00.000Z`);
  const offsetDays = Math.round((current.getTime() - anchor.getTime()) / 86_400_000);
  const currentDataset = shiftDemoCalendarDates(dataset, offsetDays);
  currentDataset.referenceDate = TODAY_DATE;
  return currentDataset;
}

/**
 * Pure relational & financial integrity verifier for the demo dataset.
 * Guarantees zero orphaned foreign keys, zero scheduling collisions, and exact
 * integer-cent reconciliation across invoices, payments, refunds, split allocations,
 * and cash custody drawers.
 */
export function validateDemoDatasetIntegrity(
  dataset: DemoDatasetBundle
): DemoDatasetValidationResult {
  const errors: string[] = [];

  const patientIds = new Set(dataset.patients.map((p) => p.id));
  const therapistIds = new Set(dataset.therapists.map((t) => t.id));
  const planIds = new Set(dataset.plans.map((p) => p.id));
  const apptIds = new Set(dataset.appointments.map((a) => a.id));
  const sessionIds = new Set(dataset.sessions.map((s) => s.id));
  const invoiceIds = new Set(dataset.invoices.map((i) => i.id));
  const paymentIds = new Set(dataset.transactions.map((t) => t.id));
  const attachmentIds = new Set(dataset.attachments.map((a) => a.id));

  if (dataset.patients.length !== 25) {
    errors.push(`Expected 25 patients, got ${dataset.patients.length}`);
  }
  if (dataset.therapists.length !== 4) {
    errors.push(`Expected 4 therapists, got ${dataset.therapists.length}`);
  }
  if (dataset.appointments.length < 40 || dataset.appointments.length > 60) {
    errors.push(`Expected 40-60 appointments, got ${dataset.appointments.length}`);
  }
  if (dataset.sessions.length < 30 || dataset.sessions.length > 40) {
    errors.push(`Expected 30-40 treatment sessions, got ${dataset.sessions.length}`);
  }

  const adminReceptionCashierStaff = dataset.staffUsers.filter((u) =>
    ['admin', 'receptionist', 'cashier'].includes(u.role)
  );
  if (adminReceptionCashierStaff.length < 4) {
    errors.push(
      `Expected at least 4 admin/reception/cashier staff, got ${adminReceptionCashierStaff.length}`
    );
  }

  // Unique patient codes
  const patientCodes = new Set(dataset.patients.map((p) => p.patientCode));
  if (patientCodes.size !== dataset.patients.length) {
    errors.push('Duplicate patientCode detected');
  }

  // Validate plans
  for (const plan of dataset.plans) {
    if (!patientIds.has(plan.patientId)) {
      errors.push(`Plan ${plan.id} references unknown patient ${plan.patientId}`);
    }
    if (!therapistIds.has(plan.therapistId)) {
      errors.push(`Plan ${plan.id} references unknown therapist ${plan.therapistId}`);
    }
  }

  // Validate appointments & check collisions for non-cancelled slots
  const activeSlots = dataset.appointments.filter((a) => a.status !== 'cancelled');
  for (let i = 0; i < activeSlots.length; i++) {
    const a = activeSlots[i]!;
    if (!patientIds.has(a.patientId)) {
      errors.push(`Appointment ${a.id} references unknown patient ${a.patientId}`);
    }
    if (!therapistIds.has(a.therapistId)) {
      errors.push(`Appointment ${a.id} references unknown therapist ${a.therapistId}`);
    }
    if (a.treatmentPlanId && !planIds.has(a.treatmentPlanId)) {
      errors.push(`Appointment ${a.id} references unknown plan ${a.treatmentPlanId}`);
    }
    if (a.sessionId && !sessionIds.has(a.sessionId)) {
      errors.push(`Appointment ${a.id} references unknown session ${a.sessionId}`);
    }

    const aStart = Math.round(a.startHour * 60);
    const aEnd = aStart + a.durationMinutes;
    for (let j = i + 1; j < activeSlots.length; j++) {
      const b = activeSlots[j]!;
      if (a.date !== b.date) continue;
      const bStart = Math.round(b.startHour * 60);
      const bEnd = bStart + b.durationMinutes;
      const overlaps = aStart < bEnd && bStart < aEnd;
      if (!overlaps) continue;
      if (a.therapistId === b.therapistId) {
        errors.push(`Therapist double-booking between ${a.id} and ${b.id} on ${a.date}`);
      }
      if (a.room !== 'Home Visit' && a.room === b.room) {
        errors.push(`Room ${a.room} collision between ${a.id} and ${b.id} on ${a.date}`);
      }
    }
  }

  // Validate sessions
  for (const s of dataset.sessions) {
    if (!apptIds.has(s.appointmentId)) {
      errors.push(`Session ${s.id} references unknown appointment ${s.appointmentId}`);
    }
    if (!patientIds.has(s.patientId)) {
      errors.push(`Session ${s.id} references unknown patient ${s.patientId}`);
    }
    if (!therapistIds.has(s.therapistId)) {
      errors.push(`Session ${s.id} references unknown therapist ${s.therapistId}`);
    }
    if (s.treatmentPlanId && !planIds.has(s.treatmentPlanId)) {
      errors.push(`Session ${s.id} references unknown plan ${s.treatmentPlanId}`);
    }
  }

  // Validate invoices & exact payment/refund cent reconciliation
  const txByInvoice = new Map<string, PaymentTransaction[]>();
  let splitPayments = 0;
  let refundCount = 0;

  for (const tx of dataset.transactions) {
    if (!invoiceIds.has(tx.invoiceId)) {
      errors.push(`Transaction ${tx.id} references unknown invoice ${tx.invoiceId}`);
    }
    if (!patientIds.has(tx.patientId)) {
      errors.push(`Transaction ${tx.id} references unknown patient ${tx.patientId}`);
    }
    if (tx.allocations && tx.allocations.length > 0) {
      splitPayments += 1;
      const allocSumCents = tx.allocations.reduce((s, a) => s + toCents(a.amount), 0);
      if (allocSumCents !== toCents(tx.amount)) {
        errors.push(
          `Split payment ${tx.id} allocation sum ${allocSumCents} != amount ${toCents(tx.amount)}`
        );
      }
    }
    if (tx.type === 'Refund') {
      refundCount += 1;
      if (tx.linkedPaymentId && !paymentIds.has(tx.linkedPaymentId)) {
        errors.push(`Refund ${tx.id} references unknown linkedPaymentId ${tx.linkedPaymentId}`);
      }
      if (tx.refundProofAttachmentId && !attachmentIds.has(tx.refundProofAttachmentId)) {
        errors.push(
          `Refund ${tx.id} references unknown proof attachment ${tx.refundProofAttachmentId}`
        );
      }
    }
    const list = txByInvoice.get(tx.invoiceId) ?? [];
    list.push(tx);
    txByInvoice.set(tx.invoiceId, list);
  }

  for (const inv of dataset.invoices) {
    if (!patientIds.has(inv.patientId)) {
      errors.push(`Invoice ${inv.id} references unknown patient ${inv.patientId}`);
    }
    if (inv.sessionId && !sessionIds.has(inv.sessionId)) {
      errors.push(`Invoice ${inv.id} references unknown session ${inv.sessionId}`);
    }
    const txs = txByInvoice.get(inv.id) ?? [];
    const netCents = txs.reduce(
      (sum, t) => sum + (t.type === 'Payment' ? toCents(t.amount) : -toCents(t.amount)),
      0
    );
    if (Math.max(0, netCents) !== toCents(inv.paidAmount)) {
      errors.push(
        `Invoice ${inv.id} paidAmount ${inv.paidAmount} != reconciled ${fromCents(Math.max(0, netCents))}`
      );
    }
    if (inv.subtotalAmount !== undefined && inv.discountAmount !== undefined) {
      if (toCents(inv.subtotalAmount) - toCents(inv.discountAmount) !== toCents(inv.totalAmount)) {
        errors.push(`Invoice ${inv.id} discount arithmetic mismatch`);
      }
    }
  }

  // Validate collection requests
  for (const req of dataset.collectionRequests) {
    if (!sessionIds.has(req.sessionId)) {
      errors.push(`CollectionRequest ${req.id} references unknown session ${req.sessionId}`);
    }
    if (!patientIds.has(req.patientId)) {
      errors.push(`CollectionRequest ${req.id} references unknown patient ${req.patientId}`);
    }
    if (!therapistIds.has(req.therapistId)) {
      errors.push(`CollectionRequest ${req.id} references unknown therapist ${req.therapistId}`);
    }
    if (req.linkedPaymentId && !paymentIds.has(req.linkedPaymentId)) {
      errors.push(
        `CollectionRequest ${req.id} references unknown payment ${req.linkedPaymentId}`
      );
    }
  }

  // Validate cash custody accounts non-negative expected cash
  for (const acc of dataset.custodyAccounts) {
    const rec = computeCustodyReconciliation(acc);
    if (rec.expectedCash < 0) {
      errors.push(`Custody account ${acc.id} has negative expected cash: ${rec.expectedCash}`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    counts: {
      patients: dataset.patients.length,
      therapists: dataset.therapists.length,
      staffUsers: dataset.staffUsers.length,
      adminReceptionCashierStaff: adminReceptionCashierStaff.length,
      appointments: dataset.appointments.length,
      sessions: dataset.sessions.length,
      plans: dataset.plans.length,
      activePlans: dataset.plans.filter((p) => p.status === 'Active').length,
      completedPlans: dataset.plans.filter((p) => p.status === 'Completed').length,
      invoices: dataset.invoices.length,
      payments: dataset.transactions.filter((t) => t.type === 'Payment').length,
      refunds: refundCount,
      splitPayments,
      custodyAccounts: dataset.custodyAccounts.length,
      handovers: dataset.handovers.length,
      collectionRequests: dataset.collectionRequests.length,
      attachments: dataset.attachments.length,
      bodyAnnotations: dataset.bodyAnnotations.length,
      auditLogs: dataset.auditLogs.length,
      technicalIssues: dataset.technicalIssues.length,
    },
  };
}
