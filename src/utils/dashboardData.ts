import type {
  Appointment,
  AppointmentStatus,
  AuditLogEntry,
  AuthUser,
  CashCustodyAccount,
  CashHandover,
  Invoice,
  Patient,
  PaymentTransaction,
  TechnicalIssue,
  Therapist,
  TreatmentPlan,
  TreatmentRoom,
  TreatmentSession,
  UserRole,
} from '../types/clinic';
import { addCurrency } from './money';
import { canAccessFinancials, canAccessTechnicalMonitoring } from './clinicLogic';
import {
  getAppointmentPresentation,
  getOperationalNow,
  type AppointmentPresentation,
} from './appointmentStatus';

/**
 * Read-only selectors for the role-specific Overview dashboards.
 *
 * This module never writes data and never introduces a new business rule: it
 * only counts/filters records that already exist in application state, using
 * the existing currency helper when amounts are displayed. Server-side RBAC
 * remains authoritative; these selectors only decide which already-authorized
 * records are shown for each role.
 */

export interface DashboardSource {
  todayDate: string;
  currentUser: AuthUser;
  patients: Patient[];
  therapists: Therapist[];
  plans: TreatmentPlan[];
  sessions: TreatmentSession[];
  appointments: Appointment[];
  invoices: Invoice[];
  transactions: PaymentTransaction[];
  custodyAccounts: CashCustodyAccount[];
  handovers: CashHandover[];
  auditLogs: AuditLogEntry[];
  technicalIssues: TechnicalIssue[];
  pendingSyncCount: number;
  conflictCount: number;
  /** Optional clock override for deterministic time-based presentation. */
  now?: Date;
}

export interface DashboardTherapistWorkload {
  therapist: Therapist;
  todayAppointments: number;
  todayBookedMinutes: number;
  todayCompletedSessions: number;
  assignedPatients: number;
}

export interface DashboardRoomUsage {
  room: TreatmentRoom;
  appointmentCount: number;
  bookedMinutes: number;
}

export interface DashboardDailyCollection {
  date: string;
  amount: number;
}

export interface DashboardPlanProgress {
  plan: TreatmentPlan;
  completedSessions: number;
  patientName: string;
}

export interface DashboardModel {
  /** IDs this dashboard is allowed to display. */
  scope: {
    therapistId: string | null;
    patientIds: Set<string>;
  };
  patients: {
    total: number;
    active: number;
    todayRegistered: number;
    demographics: { female: number; male: number; other: number };
  };
  appointments: {
    today: Appointment[];
    upcoming: Appointment[];
    waiting: Appointment[];
    awaitingConfirmation: Appointment[];
    confirmed: Appointment[];
    late: Appointment[];
    notArrived: Appointment[];
    checkedIn: Appointment[];
    inSession: Appointment[];
    completedAwaitingPayment: Appointment[];
    byStatus: Record<AppointmentStatus, number>;
    byPresentation: Record<AppointmentPresentation, number>;
  };
  sessions: {
    today: TreatmentSession[];
    byStatus: Record<TreatmentSession['status'], number>;
  };
  therapists: DashboardTherapistWorkload[];
  rooms: DashboardRoomUsage[];
  financial: {
    collectedToday: number;
    refundsToday: number;
    outstanding: number;
    dailyCollections: DashboardDailyCollection[];
  } | null;
  custody: {
    openAccounts: number;
    handoversToday: number;
    handoversWithVariance: number;
  } | null;
  operations: {
    openIssues: number;
    pendingSyncCount: number;
    conflictCount: number;
  };
  auditLogs: AuditLogEntry[];
  planProgress: DashboardPlanProgress[];
  documentationPending: TreatmentSession[];
  followUps: TreatmentSession[];
}

const APPOINTMENT_STATUSES: AppointmentStatus[] = [
  'scheduled',
  'confirmed',
  'late',
  'checked-in',
  'waiting',
  'in-session',
  'completed',
  'cancelled',
];

const APPOINTMENT_PRESENTATIONS: AppointmentPresentation[] = [
  'unconfirmed',
  'confirmed',
  'late',
  'missed',
  'arrived',
  'in-session',
  'completed',
  'cancelled',
];

const SESSION_STATUSES: TreatmentSession['status'][] = [
  'scheduled',
  'checked-in',
  'in-session',
  'completed',
];

const ROOMS: TreatmentRoom[] = ['Room 1', 'Room 2', 'Home Visit'];

function emptyAppointmentCounts(): Record<AppointmentStatus, number> {
  return Object.fromEntries(APPOINTMENT_STATUSES.map((s) => [s, 0])) as Record<
    AppointmentStatus,
    number
  >;
}

function emptyPresentationCounts(): Record<AppointmentPresentation, number> {
  return Object.fromEntries(
    APPOINTMENT_PRESENTATIONS.map((state) => [state, 0])
  ) as Record<AppointmentPresentation, number>;
}

function emptySessionCounts(): Record<TreatmentSession['status'], number> {
  return Object.fromEntries(SESSION_STATUSES.map((s) => [s, 0])) as Record<
    TreatmentSession['status'],
    number
  >;
}

function sumAmounts(records: Array<{ amount: number }>): number {
  return records.reduce((total, record) => addCurrency(total, record.amount), 0);
}

/**
 * Therapist dashboards are scoped to the authenticated user's therapistId.
 * When the account has no linked therapist profile, every patient-scoped list
 * is empty rather than falling back to other clinicians' records.
 */
function resolveTherapistScope(source: DashboardSource): {
  therapistId: string | null;
  patientIds: Set<string>;
} {
  const therapistId = source.currentUser.therapistId ?? null;
  if (!therapistId) return { therapistId: null, patientIds: new Set() };

  const assigned = new Set<string>();
  for (const appointment of source.appointments) {
    if (appointment.therapistId === therapistId) {
      assigned.add(appointment.patientId);
    }
  }
  for (const patient of source.patients) {
    if (patient.treatingTherapistId === therapistId) {
      assigned.add(patient.id);
    }
  }
  for (const plan of source.plans) {
    if (plan.therapistId === therapistId) {
      assigned.add(plan.patientId);
    }
  }
  return { therapistId, patientIds: assigned };
}

export function buildDashboardModel(
  role: UserRole,
  source: DashboardSource
): DashboardModel {
  const scope =
    role === 'therapist'
      ? resolveTherapistScope(source)
      : {
          therapistId: null,
          patientIds: new Set(source.patients.map((p) => p.id)),
        };

  const inScopeAppointment = (appointment: Appointment) =>
    role !== 'therapist' || appointment.therapistId === scope.therapistId;
  const inScopeSession = (session: TreatmentSession) =>
    role !== 'therapist' || session.therapistId === scope.therapistId;
  const inScopePatient = (patient: Patient) =>
    role !== 'therapist' || scope.patientIds.has(patient.id);
  const inScopePlan = (plan: TreatmentPlan) =>
    role !== 'therapist' || scope.patientIds.has(plan.patientId);

  const scopedPatients = source.patients.filter(inScopePatient);
  const scopedAppointments = source.appointments.filter(inScopeAppointment);
  const scopedSessions = source.sessions.filter(inScopeSession);
  const scopedPlans = source.plans.filter(inScopePlan);

  const todayAppointments = scopedAppointments
    .filter((a) => a.date === source.todayDate)
    .sort((a, b) => a.startHour - b.startHour);
  const upcomingAppointments = scopedAppointments
    .filter((a) => a.date > source.todayDate && a.status !== 'cancelled')
    .sort((a, b) =>
      a.date === b.date ? a.startHour - b.startHour : a.date.localeCompare(b.date)
    );
  const waitingAppointments = todayAppointments.filter(
    (a) => a.status === 'waiting' || a.status === 'checked-in'
  );

  const clinicNow = getOperationalNow(source.todayDate, source.now);
  const presentationByAppointment = new Map<string, AppointmentPresentation>();
  const appointmentCounts = emptyAppointmentCounts();
  const presentationCounts = emptyPresentationCounts();
  for (const appointment of scopedAppointments) {
    if (appointment.date !== source.todayDate) continue;
    const presentation = getAppointmentPresentation(appointment, clinicNow);
    presentationByAppointment.set(appointment.id, presentation);
    appointmentCounts[appointment.status] += 1;
    presentationCounts[presentation] += 1;
  }

  const byPresentation = (state: AppointmentPresentation) =>
    todayAppointments.filter(
      (appointment) => presentationByAppointment.get(appointment.id) === state
    );

  const awaitingPaymentSessionIds = new Set(
    canAccessFinancials(role)
      ? source.invoices
          .filter(
            (invoice) =>
              invoice.status === 'Unpaid' || invoice.status === 'Partial'
          )
          .map((invoice) => invoice.sessionId)
          .filter((sessionId): sessionId is string => Boolean(sessionId))
      : []
  );
  const completedAwaitingPayment = canAccessFinancials(role)
    ? todayAppointments.filter(
        (appointment) =>
          appointment.status === 'completed' &&
          Boolean(appointment.sessionId) &&
          awaitingPaymentSessionIds.has(appointment.sessionId!)
      )
    : [];

  const todaySessions = scopedSessions.filter(
    (s) => s.date === source.todayDate
  );
  const sessionCounts = emptySessionCounts();
  for (const session of scopedSessions) {
    if (session.date === source.todayDate) sessionCounts[session.status] += 1;
  }

  const activePlanPatientIds = new Set(
    scopedPlans.filter((p) => p.status === 'Active').map((p) => p.patientId)
  );

  const therapists: DashboardTherapistWorkload[] = source.therapists
    .filter((therapist) =>
      role === 'therapist' ? therapist.id === scope.therapistId : true
    )
    .map((therapist) => {
      const assignedAppointments = todayAppointments.filter(
        (a) => a.therapistId === therapist.id && a.status !== 'cancelled'
      );
      return {
        therapist,
        todayAppointments: todayAppointments.filter(
          (a) => a.therapistId === therapist.id
        ).length,
        todayBookedMinutes: assignedAppointments.reduce(
          (minutes, appointment) => minutes + appointment.durationMinutes,
          0
        ),
        todayCompletedSessions: scopedSessions.filter(
          (s) =>
            s.therapistId === therapist.id &&
            s.date === source.todayDate &&
            s.status === 'completed'
        ).length,
        assignedPatients: scopedPatients.filter(
          (p) => p.treatingTherapistId === therapist.id
        ).length,
      };
    });

  const rooms: DashboardRoomUsage[] = ROOMS.map((room) => {
    const roomAppointments = todayAppointments.filter((a) => a.room === room);
    return {
      room,
      appointmentCount: roomAppointments.length,
      bookedMinutes: roomAppointments.reduce(
        (minutes, a) => minutes + a.durationMinutes,
        0
      ),
    };
  });

  const financial = canAccessFinancials(role)
    ? {
        collectedToday: sumAmounts(
          source.transactions.filter(
            (t) => t.date === source.todayDate && t.type === 'Payment'
          )
        ),
        refundsToday: sumAmounts(
          source.transactions.filter(
            (t) => t.date === source.todayDate && t.type === 'Refund'
          )
        ),
        outstanding: scopedInvoices(source.invoices, scope.patientIds, role)
          .filter((inv) => inv.status === 'Unpaid' || inv.status === 'Partial')
          .reduce(
            (total, inv) =>
              addCurrency(total, Math.max(0, inv.totalAmount - inv.paidAmount)),
            0
          ),
        dailyCollections: buildDailyCollections(
          source.transactions,
          source.todayDate
        ),
      }
    : null;

  const custody =
    role === 'owner' || role === 'admin' || role === 'receptionist'
      ? {
          openAccounts: source.custodyAccounts.filter(
            (a) => a.status === 'Open'
          ).length,
          handoversToday: source.handovers.filter(
            (h) => h.date === source.todayDate
          ).length,
          handoversWithVariance: source.handovers.filter(
            (h) => h.date === source.todayDate && h.variance !== 0
          ).length,
        }
      : null;

  const planProgress: DashboardPlanProgress[] = scopedPlans
    .filter((plan) => plan.status === 'Active')
    .map((plan) => ({
      plan,
      completedSessions: scopedSessions.filter(
        (s) => s.treatmentPlanId === plan.id && s.status === 'completed'
      ).length,
      patientName:
        scopedPatients.find((p) => p.id === plan.patientId)?.name ?? '',
    }));

  return {
    scope,
    patients: {
      total: scopedPatients.length,
      active: activePlanPatientIds.size,
      todayRegistered: scopedPatients.filter(
        (p) => p.registeredAt === source.todayDate
      ).length,
      demographics: {
        female: scopedPatients.filter((p) => p.sex === 'F').length,
        male: scopedPatients.filter((p) => p.sex === 'M').length,
        other: scopedPatients.filter((p) => p.sex === 'X').length,
      },
    },
    appointments: {
      today: todayAppointments,
      upcoming: upcomingAppointments,
      waiting: waitingAppointments,
      awaitingConfirmation: byPresentation('unconfirmed'),
      confirmed: byPresentation('confirmed'),
      late: byPresentation('late'),
      notArrived: byPresentation('missed'),
      checkedIn: todayAppointments.filter(
        (a) => a.status === 'checked-in' || a.status === 'waiting'
      ),
      inSession: todayAppointments.filter((a) => a.status === 'in-session'),
      completedAwaitingPayment,
      byStatus: appointmentCounts,
      byPresentation: presentationCounts,
    },
    sessions: {
      today: todaySessions,
      byStatus: sessionCounts,
    },
    therapists,
    rooms,
    financial,
    custody,
    operations: {
      openIssues: canAccessTechnicalMonitoring(role)
        ? (source.technicalIssues ?? []).filter(
            (issue) =>
              issue.status === 'Open' || issue.status === 'Investigating'
          ).length
        : 0,
      pendingSyncCount: canAccessTechnicalMonitoring(role)
        ? source.pendingSyncCount
        : 0,
      conflictCount: canAccessTechnicalMonitoring(role)
        ? source.conflictCount
        : 0,
    },
    auditLogs:
      role === 'owner' || role === 'admin' ? (source.auditLogs ?? []).slice(0, 5) : [],
    planProgress: role === 'therapist' ? planProgress : [],
    documentationPending:
      role === 'therapist'
        ? scopedSessions.filter(
            (s) => s.status === 'completed' && !s.progressNote
          )
        : [],
    followUps:
      role === 'therapist'
        ? scopedSessions
            .filter((s) => Boolean(s.followUpRecommendation))
            .slice(-5)
        : [],
  };
}

function scopedInvoices(
  invoices: Invoice[],
  patientIds: Set<string>,
  role: UserRole
): Invoice[] {
  return role === 'therapist'
    ? invoices.filter((invoice) => patientIds.has(invoice.patientId))
    : invoices;
}

/** Five-day recorded-collection series used by the owner trend strip. */
function buildDailyCollections(
  transactions: PaymentTransaction[],
  todayDate: string
): DashboardDailyCollection[] {
  const dates: string[] = [];
  const cursor = new Date(`${todayDate}T00:00:00Z`);
  cursor.setUTCDate(cursor.getUTCDate() - 4);
  for (let index = 0; index < 5; index += 1) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates.map((date) => ({
    date,
    amount: sumAmounts(
      transactions.filter((t) => t.date === date && t.type === 'Payment')
    ),
  }));
}
