import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type {
  Appointment,
  CashCustodyAccount,
  CashHandover,
  Invoice,
  Patient,
  PaymentTransaction,
  StaffUser,
  Therapist,
  TreatmentPlan,
  TreatmentSession,
} from '../types/clinic';
import {
  computeOverviewClinicOperations,
  computeOverviewClinicalPerformance,
  computeOverviewDoctorLoad,
  computeOverviewFinancialInsights,
  computeOverviewKpis,
  computeOverviewRevenueSummary,
  computeOverviewStaffSummary,
  getCurrentSystemIsoDate,
  resolveInitialOverviewCurrency,
} from './overviewAnalytics';

const THERAPISTS: Therapist[] = [
  {
    id: 'ther-1',
    name: 'Dr. Clara Chen',
    credentials: 'DPT, OCS',
    specialty: 'Orthopedic & Spine Rehab',
    role: 'Lead Physiotherapist',
    branch: 'Main Physiotherapy Clinic',
    status: 'in-session',
    assignedRoom: 'Room 1',
    initials: 'CC',
  },
  {
    id: 'ther-2',
    name: 'Dr. Alexander Bennett',
    credentials: 'DPT, SCS',
    specialty: 'Sports & ACL Rehabilitation',
    role: 'Senior Sports PT',
    branch: 'Main Physiotherapy Clinic',
    status: 'available',
    assignedRoom: 'Room 2',
    initials: 'AB',
  },
  {
    id: 'ther-3',
    name: 'Sarah Jenkins',
    credentials: 'MPT, NCS',
    specialty: 'Neurological & Home Mobility',
    role: 'Rehab Specialist',
    branch: 'Main Physiotherapy Clinic',
    status: 'home-visit',
    assignedRoom: 'Home Visit',
    initials: 'SJ',
  },
  {
    id: 'ther-4',
    name: 'Tariq Al-Harbi',
    credentials: 'PT, MSc',
    specialty: 'Manual Therapy & Dry Needling',
    role: 'Physiotherapist',
    branch: 'Main Physiotherapy Clinic',
    status: 'available',
    assignedRoom: 'Room 2',
    initials: 'TH',
  },
];

const APPOINTMENTS: Appointment[] = [
  {
    id: 'a-1',
    patientId: 'p-1',
    therapistId: 'ther-1',
    sessionId: 's-1',
    date: '2026-11-14',
    startHour: 9,
    durationMinutes: 45,
    visitType: 'In-Clinic',
    room: 'Room 1',
    status: 'in-session',
    reason: 'Shoulder',
  },
  {
    id: 'a-2',
    patientId: 'p-2',
    therapistId: 'ther-2',
    sessionId: 's-2',
    date: '2026-11-14',
    startHour: 9.5,
    durationMinutes: 45,
    visitType: 'In-Clinic',
    room: 'Room 2',
    status: 'waiting',
    reason: 'ACL',
  },
  {
    id: 'a-3',
    patientId: 'p-3',
    therapistId: 'ther-1',
    sessionId: 's-3',
    date: '2026-11-14',
    startHour: 10.5,
    durationMinutes: 45,
    visitType: 'In-Clinic',
    room: 'Room 1',
    status: 'checked-in',
    reason: 'Lumbar',
  },
  {
    id: 'a-4',
    patientId: 'p-4',
    therapistId: 'ther-4',
    sessionId: 's-4',
    date: '2026-11-14',
    startHour: 8.25,
    durationMinutes: 45,
    visitType: 'In-Clinic',
    room: 'Room 2',
    status: 'completed',
    reason: 'Cervical',
  },
  {
    id: 'a-5',
    patientId: 'p-5',
    therapistId: 'ther-3',
    date: '2026-11-14',
    startHour: 11,
    durationMinutes: 60,
    visitType: 'Home Visit',
    room: 'Home Visit',
    status: 'cancelled',
    reason: 'Cancelled home visit',
  },
  {
    id: 'a-6',
    patientId: 'p-6',
    therapistId: 'ther-2',
    sessionId: 's-6',
    date: '2026-11-10',
    startHour: 12,
    durationMinutes: 45,
    visitType: 'In-Clinic',
    room: 'Room 2',
    status: 'completed',
    reason: 'Prior week session',
  },
  {
    id: 'a-7',
    patientId: 'p-7',
    therapistId: 'ther-1',
    sessionId: 's-7',
    date: '2026-10-18',
    startHour: 10,
    durationMinutes: 45,
    visitType: 'In-Clinic',
    room: 'Room 1',
    status: 'completed',
    reason: 'Prior month session',
  },
];

const SESSIONS: TreatmentSession[] = [
  {
    id: 's-1',
    appointmentId: 'a-1',
    patientId: 'p-1',
    therapistId: 'ther-1',
    date: '2026-11-14',
    startTime: '09:00',
    visitType: 'In-Clinic',
    room: 'Room 1',
    status: 'in-session',
    painScoreBefore: 5,
    treatmentDetails: '',
    therapistNotes: '',
    patientProgress: '',
    followUpRecommendation: '',
  },
  {
    id: 's-2',
    appointmentId: 'a-2',
    patientId: 'p-2',
    therapistId: 'ther-2',
    date: '2026-11-14',
    startTime: '09:30',
    visitType: 'In-Clinic',
    room: 'Room 2',
    status: 'checked-in',
    painScoreBefore: 4,
    treatmentDetails: '',
    therapistNotes: '',
    patientProgress: '',
    followUpRecommendation: '',
  },
  {
    id: 's-3',
    appointmentId: 'a-3',
    patientId: 'p-3',
    therapistId: 'ther-1',
    date: '2026-11-14',
    startTime: '10:30',
    visitType: 'In-Clinic',
    room: 'Room 1',
    status: 'scheduled',
    painScoreBefore: 4,
    treatmentDetails: '',
    therapistNotes: '',
    patientProgress: '',
    followUpRecommendation: '',
  },
  {
    id: 's-4',
    appointmentId: 'a-4',
    patientId: 'p-4',
    therapistId: 'ther-4',
    date: '2026-11-14',
    startTime: '08:15',
    endTime: '09:00',
    visitType: 'In-Clinic',
    room: 'Room 2',
    status: 'completed',
    painScoreBefore: 5,
    painScoreAfter: 2,
    treatmentDetails: '',
    therapistNotes: '',
    patientProgress: '',
    followUpRecommendation: '',
  },
  {
    id: 's-6',
    appointmentId: 'a-6',
    patientId: 'p-6',
    therapistId: 'ther-2',
    date: '2026-11-10',
    startTime: '12:00',
    endTime: '12:45',
    visitType: 'In-Clinic',
    room: 'Room 2',
    status: 'completed',
    painScoreBefore: 6,
    painScoreAfter: 4,
    treatmentDetails: '',
    therapistNotes: '',
    patientProgress: '',
    followUpRecommendation: '',
  },
  {
    id: 's-7',
    appointmentId: 'a-7',
    patientId: 'p-7',
    therapistId: 'ther-1',
    date: '2026-10-18',
    startTime: '10:00',
    endTime: '10:45',
    visitType: 'In-Clinic',
    room: 'Room 1',
    status: 'completed',
    painScoreBefore: 7,
    painScoreAfter: 3,
    treatmentDetails: '',
    therapistNotes: '',
    patientProgress: '',
    followUpRecommendation: '',
  },
];

const INVOICES: Invoice[] = [
  {
    id: 'inv-usd-today',
    invoiceNumber: 'INV-1',
    patientId: 'p-4',
    description: 'Single USD session',
    totalAmount: 95,
    paidAmount: 95,
    status: 'Paid',
    issuedDate: '2026-11-14',
    currency: 'USD',
  },
  {
    id: 'inv-usd-month',
    invoiceNumber: 'INV-2',
    patientId: 'p-6',
    description: 'Package USD',
    totalAmount: 500,
    paidAmount: 300,
    status: 'Partial',
    issuedDate: '2026-11-10',
    currency: 'USD',
  },
  {
    id: 'inv-egp-today',
    invoiceNumber: 'INV-3',
    patientId: 'p-1',
    description: 'EGP Session',
    totalAmount: 1000,
    paidAmount: 600,
    status: 'Partial',
    issuedDate: '2026-11-14',
    currency: 'EGP',
  },
  {
    id: 'inv-usd-old',
    invoiceNumber: 'INV-4',
    patientId: 'p-7',
    description: 'October USD package',
    totalAmount: 400,
    paidAmount: 400,
    status: 'Paid',
    issuedDate: '2026-10-18',
    currency: 'USD',
  },
];

const TRANSACTIONS: PaymentTransaction[] = [
  {
    id: 'tx-1',
    receiptNumber: 'RCP-1',
    invoiceId: 'inv-usd-today',
    patientId: 'p-4',
    amount: 585,
    method: 'Cash',
    type: 'Payment',
    date: '2026-11-14',
    timestamp: '09:00',
    collectedByEmployeeId: 'emp-1',
    notes: 'Cash payment',
    currency: 'USD',
  },
  {
    id: 'tx-2',
    receiptNumber: 'RCP-2',
    invoiceId: 'inv-usd-today',
    patientId: 'p-4',
    amount: 40,
    method: 'Cash',
    type: 'Refund',
    refundChannel: 'Cash',
    date: '2026-11-14',
    timestamp: '10:00',
    collectedByEmployeeId: 'emp-1',
    notes: 'Partial cash refund',
    currency: 'USD',
  },
  {
    id: 'tx-3',
    receiptNumber: 'RCP-3',
    invoiceId: 'inv-egp-today',
    patientId: 'p-1',
    amount: 600,
    method: 'Split',
    allocations: [
      {
        methodCode: 'Cash',
        methodNameEn: 'Cash',
        methodNameAr: 'نقدي',
        amount: 400,
        isCash: true,
      },
      {
        methodCode: 'InstaPay',
        methodNameEn: 'InstaPay',
        methodNameAr: 'إنستاباي',
        amount: 200,
        isCash: false,
      },
    ],
    type: 'Payment',
    date: '2026-11-14',
    timestamp: '10:30',
    collectedByEmployeeId: 'emp-1',
    notes: 'Split EGP payment',
    currency: 'EGP',
  },
  {
    id: 'tx-4',
    receiptNumber: 'RCP-4',
    invoiceId: 'inv-usd-month',
    patientId: 'p-6',
    amount: 300,
    method: 'Card',
    type: 'Payment',
    date: '2026-11-10',
    timestamp: '12:30',
    collectedByEmployeeId: 'emp-1',
    notes: 'Card payment',
    currency: 'USD',
  },
];

describe('computeOverviewKpis', () => {
  it('computes today KPIs accurately and excludes cancelled from completion rate', () => {
    const kpis = computeOverviewKpis({
      appointments: APPOINTMENTS,
      sessions: SESSIONS,
      therapists: THERAPISTS,
      period: 'today',
      referenceDate: '2026-11-14',
    });

    assert.equal(kpis.appointmentsCount, 5);
    assert.equal(kpis.availableTherapistsCount, 2);
    assert.equal(kpis.waitingQueueCount, 2); // waiting + checked-in
    assert.equal(kpis.activeSessionsCount, 1);
    assert.equal(kpis.occupiedRoomsCount, 1);
    assert.equal(kpis.totalTreatmentRooms, 2);
    assert.equal(kpis.completedSessionsCount, 1);
    assert.equal(kpis.nonCancelledCount, 4);
    assert.equal(kpis.completionRate, 25);
  });

  it('expands counts cleanly across month and all periods', () => {
    const month = computeOverviewKpis({
      appointments: APPOINTMENTS,
      sessions: SESSIONS,
      therapists: THERAPISTS,
      period: 'month',
      referenceDate: '2026-11-14',
    });
    assert.equal(month.appointmentsCount, 6);
    assert.equal(month.completedSessionsCount, 2);

    const all = computeOverviewKpis({
      appointments: APPOINTMENTS,
      sessions: SESSIONS,
      therapists: THERAPISTS,
      period: 'all',
      referenceDate: '2026-11-14',
    });
    assert.equal(all.appointmentsCount, 7);
    assert.equal(all.completedSessionsCount, 3);
  });
});

describe('computeOverviewRevenueSummary', () => {
  it('calculates exact single-currency net collected, refunds, collection rate, and method mix without mixing currencies', () => {
    const usdToday = computeOverviewRevenueSummary({
      invoices: INVOICES,
      transactions: TRANSACTIONS,
      period: 'today',
      referenceDate: '2026-11-14',
      currency: 'USD',
    });

    assert.equal(usdToday.grossCollected, 585);
    assert.equal(usdToday.refundsTotal, 40);
    assert.equal(usdToday.netCollected, 545);
    assert.equal(usdToday.billedAmount, 95);
    assert.equal(usdToday.uncollectedBalance, 0);
    assert.equal(usdToday.collectionRate, 100);
    assert.equal(usdToday.invoiceCount, 1);
    assert.equal(usdToday.dailySeries.length, 1);
    assert.equal(usdToday.dailySeries[0]?.label, '11-14');
    assert.equal(usdToday.dailySeries[0]?.netAmount, 545);
    assert.deepEqual(usdToday.paymentMethodMix, [
      { methodKey: 'Cash', label: 'Cash', amount: 585, percentage: 100 },
    ]);
  });

  it('keeps EGP isolated from USD and expands split allocations properly', () => {
    const egpToday = computeOverviewRevenueSummary({
      invoices: INVOICES,
      transactions: TRANSACTIONS,
      period: 'today',
      referenceDate: '2026-11-14',
      currency: 'EGP',
    });

    assert.equal(egpToday.netCollected, 600);
    assert.equal(egpToday.billedAmount, 1000);
    assert.equal(egpToday.uncollectedBalance, 400);
    assert.equal(egpToday.collectionRate, 60);
    assert.equal(egpToday.paymentMethodMix.length, 2);
    assert.equal(egpToday.paymentMethodMix[0]?.methodKey, 'Cash');
    assert.equal(egpToday.paymentMethodMix[0]?.amount, 400);
    assert.equal(egpToday.paymentMethodMix[1]?.methodKey, 'InstaPay');
    assert.equal(egpToday.paymentMethodMix[1]?.amount, 200);
  });

  it('aggregates multiple days for This Month without leaking prior months', () => {
    const usdMonth = computeOverviewRevenueSummary({
      invoices: INVOICES,
      transactions: TRANSACTIONS,
      period: 'month',
      referenceDate: '2026-11-14',
      currency: 'USD',
    });

    assert.equal(usdMonth.dailySeries.length, 2);
    assert.equal(usdMonth.dailySeries[0]?.label, '11-10');
    assert.equal(usdMonth.dailySeries[1]?.label, '11-14');
    assert.equal(usdMonth.netCollected, 845); // 300 + 545
    assert.equal(usdMonth.billedAmount, 595); // 95 + 500
    assert.equal(usdMonth.uncollectedBalance, 200);
  });

  it('resolves initial overview currency cleanly without mixing', () => {
    assert.equal(
      resolveInitialOverviewCurrency('EGP', [INVOICES[0]], [TRANSACTIONS[0]]),
      'USD'
    );
    assert.equal(
      resolveInitialOverviewCurrency('EGP', INVOICES, TRANSACTIONS),
      'EGP'
    );
  });
});

describe('computeOverviewDoctorLoad', () => {
  it('ranks doctors by completed sessions and calculates real VAS pain delta', () => {
    const load = computeOverviewDoctorLoad({
      therapists: THERAPISTS,
      sessions: SESSIONS,
      appointments: APPOINTMENTS,
      period: 'today',
      referenceDate: '2026-11-14',
    });

    assert.equal(load.readyCount, 2);
    assert.equal(load.totalTherapists, 4);
    assert.equal(load.doctors[0]?.therapist.id, 'ther-4');
    assert.equal(load.doctors[0]?.completedCount, 1);
    assert.equal(load.doctors[0]?.totalCount, 1);
    assert.equal(load.doctors[0]?.completionRate, 100);
    assert.equal(load.doctors[0]?.avgPainDelta, -3);

    const clara = load.doctors.find((d) => d.therapist.id === 'ther-1');
    assert.equal(clara?.totalCount, 2);
    assert.equal(clara?.completedCount, 0);
    assert.equal(clara?.avgPainDelta, null);
  });
});

describe('computeOverviewClinicOperations', () => {
  const PATIENTS: Patient[] = [
    {
      id: 'p-1',
      patientCode: 'PT-1',
      name: 'Nour Hassan',
      age: 34,
      sex: 'F',
      phone: '0100',
      dob: '1992-01-01',
      address: 'Cairo',
      diagnosis: 'Shoulder',
      medicalHistory: '',
      initialAssessment: '',
      treatingTherapistId: 'ther-1',
      branch: 'Main Physiotherapy Clinic',
      precautions: [],
      registeredAt: '2026-11-14',
      documents: [],
      clinicalNotes: [],
    },
    {
      id: 'p-2',
      patientCode: 'PT-2',
      name: 'Karim Adel',
      age: 29,
      sex: 'M',
      phone: '0101',
      dob: '1997-01-01',
      address: 'Giza',
      diagnosis: 'ACL',
      medicalHistory: '',
      initialAssessment: '',
      treatingTherapistId: 'ther-2',
      branch: 'Main Physiotherapy Clinic',
      precautions: [],
      registeredAt: '2026-11-10',
      documents: [],
      clinicalNotes: [],
    },
  ];

  const PLANS: TreatmentPlan[] = [
    {
      id: 'pl-1',
      patientId: 'p-1',
      therapistId: 'ther-1',
      title: 'Shoulder Rehab',
      diagnosis: 'Shoulder',
      packageName: '4-Session Pack',
      totalSessions: 4,
      goals: 'Restore ROM',
      status: 'Active',
      startDate: '2026-11-01',
    },
    {
      id: 'pl-2',
      patientId: 'p-2',
      therapistId: 'ther-2',
      title: 'ACL Phase I',
      diagnosis: 'ACL',
      packageName: '10-Session Pack',
      totalSessions: 10,
      goals: 'Strength',
      status: 'Completed',
      startDate: '2026-10-01',
    },
  ];

  it('tracks new patients, cancellations, no-shows, upcoming appointments, room utilization, and near-completion plans across periods', () => {
    const opsAppts: Appointment[] = [
      ...APPOINTMENTS,
      {
        id: 'a-noshow',
        patientId: 'p-2',
        therapistId: 'ther-2',
        date: '2026-11-14',
        startHour: 8,
        durationMinutes: 45,
        visitType: 'In-Clinic',
        room: 'Room 2',
        status: 'scheduled',
        reason: 'Missed morning slot',
      },
      {
        id: 'a-upcoming',
        patientId: 'p-1',
        therapistId: 'ther-1',
        date: '2026-11-16',
        startHour: 11,
        durationMinutes: 45,
        visitType: 'In-Clinic',
        room: 'Room 1',
        status: 'confirmed',
        reason: 'Follow-up visit',
      },
    ];

    const planSessions: TreatmentSession[] = [
      ...SESSIONS,
      { ...SESSIONS[3], id: 'sp-1', patientId: 'p-1', treatmentPlanId: 'pl-1', status: 'completed' },
      { ...SESSIONS[3], id: 'sp-2', patientId: 'p-1', treatmentPlanId: 'pl-1', status: 'completed' },
      { ...SESSIONS[3], id: 'sp-3', patientId: 'p-1', treatmentPlanId: 'pl-1', status: 'completed' },
    ];

    // Noon on 2026-11-14 makes the 08:00 scheduled appointment a missed no-show
    const noonNow = new Date(2026, 10, 14, 12, 0, 0);

    const todayOps = computeOverviewClinicOperations({
      patients: PATIENTS,
      appointments: opsAppts,
      sessions: planSessions,
      plans: PLANS,
      therapists: THERAPISTS,
      period: 'today',
      referenceDate: '2026-11-14',
      now: noonNow,
    });

    assert.equal(todayOps.newPatientsCount, 1);
    assert.equal(todayOps.cancelledAppointmentsCount, 1);
    assert.equal(todayOps.noShowAppointmentsCount, 1);
    assert.equal(todayOps.upcomingAppointmentsCount, 2); // a-noshow (scheduled today) + a-upcoming (future)
    assert.equal(todayOps.activePlansCount, 1);
    assert.equal(todayOps.completedPlansCount, 1);
    assert.equal(todayOps.plansNearCompletion.length, 1);
    assert.equal(todayOps.plansNearCompletion[0]?.remaining, 1);
    assert.equal(todayOps.plansNearCompletion[0]?.completionRate, 75);

    const room1 = todayOps.roomUtilization.find((r) => r.room === 'Room 1');
    assert.equal(room1?.isOccupiedNow, true);
    assert.equal(room1?.bookedMinutes, 90);

    const monthOps = computeOverviewClinicOperations({
      patients: PATIENTS,
      appointments: opsAppts,
      sessions: planSessions,
      plans: PLANS,
      therapists: THERAPISTS,
      period: 'month',
      referenceDate: '2026-11-14',
      now: noonNow,
    });
    assert.equal(monthOps.newPatientsCount, 2);
  });
});

describe('computeOverviewFinancialInsights', () => {
  const CUSTODY: CashCustodyAccount[] = [
    {
      id: 'cust-1',
      employeeId: 'emp-1',
      employeeName: 'Karim Nabil',
      role: 'cashier',
      date: '2026-11-14',
      currency: 'EGP',
      openingBalance: 1000,
      cashCollections: 400,
      cashRefunds: 0,
      cashHandedOver: 200,
      actualCountedCash: null,
      status: 'Open',
    },
  ];
  const HANDOVERS: CashHandover[] = [
    {
      id: 'ho-1',
      fromEmployeeId: 'emp-1',
      fromEmployeeName: 'Karim Nabil',
      toEmployeeId: 'emp-3',
      toEmployeeName: 'Dr. Clara Chen',
      currency: 'EGP',
      amount: 200,
      expectedAmount: 200,
      actualAmount: 200,
      variance: 0,
      date: '2026-11-14',
      timestamp: '2026-11-14T15:00:00Z',
      notes: 'Midday drop',
    },
  ];

  it('separates collected today/month, outstanding balances, and verified net cash movement per currency without subtracting handovers', () => {
    const egpToday = computeOverviewFinancialInsights({
      invoices: INVOICES,
      transactions: TRANSACTIONS,
      custodyAccounts: CUSTODY,
      handovers: HANDOVERS,
      period: 'today',
      referenceDate: '2026-11-14',
      currency: 'EGP',
    });

    assert.equal(egpToday.collectedTodayNet, 600);
    assert.equal(egpToday.collectedMonthNet, 600);
    assert.equal(egpToday.outstandingTotalBalance, 400);
    assert.equal(egpToday.outstandingInvoiceCount, 1);
    assert.equal(egpToday.rangeInvoicedAmount, 1000);
    // Split EGP payment had 400 Cash + 200 InstaPay -> cash inflow = 400, handover (200) is NOT subtracted
    assert.equal(egpToday.cashInflow, 400);
    assert.equal(egpToday.cashOutflowRefunds, 0);
    assert.equal(egpToday.netCashMovement, 400);
    assert.equal(egpToday.cashHandoversTotal, 200);
    assert.equal(egpToday.openCustodyAccountsCount, 1);
    assert.equal(egpToday.expensesConfigured, false);
    assert.equal(egpToday.payrollConfigured, false);

    const usdToday = computeOverviewFinancialInsights({
      invoices: INVOICES,
      transactions: TRANSACTIONS,
      custodyAccounts: CUSTODY,
      handovers: HANDOVERS,
      period: 'today',
      referenceDate: '2026-11-14',
      currency: 'USD',
    });

    assert.equal(usdToday.collectedTodayNet, 545); // 585 - 40 refund
    assert.equal(usdToday.collectedMonthNet, 845); // 545 + 300 card on Nov 10
    assert.equal(usdToday.outstandingTotalBalance, 200); // inv-usd-month 500 - 300
    assert.equal(usdToday.cashInflow, 585);
    assert.equal(usdToday.cashOutflowRefunds, 40);
    assert.equal(usdToday.netCashMovement, 545);
  });
});

describe('computeOverviewClinicalPerformance & computeOverviewStaffSummary', () => {
  it('computes doctor workload, room occupancy, VAS outcomes, and follow-up queue respecting therapist scope', () => {
    const sessionsWithFollowUp: TreatmentSession[] = [
      ...SESSIONS,
      {
        ...SESSIONS[3],
        id: 's-fu',
        patientId: 'p-4',
        therapistId: 'ther-4',
        date: '2026-11-14',
        progressStatus: 'improved',
        followUpRecommendation: 'Re-evaluate cervical rotation in 4 days',
      },
    ];

    const perfAll = computeOverviewClinicalPerformance({
      therapists: THERAPISTS,
      patients: [],
      appointments: APPOINTMENTS,
      sessions: sessionsWithFollowUp,
      plans: [],
      period: 'today',
      referenceDate: '2026-11-14',
    });

    assert.equal(perfAll.occupiedRoomsCount, 1);
    assert.equal(perfAll.totalClinicRooms, 2);
    assert.equal(perfAll.progressBreakdown.improved, 2);
    assert.equal(perfAll.progressBreakdown.avgPainDelta, -3);
    assert.ok(perfAll.followUpRequirements.some((f) => f.reason === 'follow_up_note'));

    const scoped = computeOverviewClinicalPerformance({
      therapists: THERAPISTS,
      patients: [],
      appointments: APPOINTMENTS,
      sessions: sessionsWithFollowUp,
      plans: [],
      period: 'today',
      referenceDate: '2026-11-14',
      therapistScopeId: 'ther-2',
    });
    assert.equal(scoped.doctorWorkload.length, 1);
    assert.equal(scoped.doctorWorkload[0]?.therapist.id, 'ther-2');
    assert.equal(scoped.doctorWorkload[0]?.upcomingAppointments, 1);
  });

  it('summarizes staff counts and role breakdown for HR & management views', () => {
    const staff: StaffUser[] = [
      { id: 'u1', username: 'owner', role: 'owner', displayName: 'Owner', title: 'Director', initials: 'OW', isActive: true },
      { id: 'u2', username: 'pt1', role: 'therapist', displayName: 'PT 1', title: 'PT', initials: 'P1', isActive: true },
      { id: 'u3', username: 'cash1', role: 'cashier', displayName: 'Cashier', title: 'Cashier', initials: 'CA', isActive: true },
      { id: 'u4', username: 'old', role: 'receptionist', displayName: 'Old Desk', title: 'Desk', initials: 'OD', isActive: false },
    ];
    const summary = computeOverviewStaffSummary({ staffUsers: staff, therapists: THERAPISTS });
    assert.equal(summary.totalStaff, 4);
    assert.equal(summary.activeStaff, 3);
    assert.equal(summary.inactiveStaff, 1);
    assert.equal(summary.clinicalCount, 2);
    assert.equal(summary.adminOperationsCount, 2);
    assert.equal(summary.payrollConfigured, false);
  });

  it('resolves the actual local system date formatted as YYYY-MM-DD without hardcoded demo dates', () => {
    assert.equal(getCurrentSystemIsoDate(new Date(2026, 0, 5, 9, 30, 0)), '2026-01-05');
    assert.equal(getCurrentSystemIsoDate(new Date(2026, 11, 8, 23, 59, 0)), '2026-12-08');
    const now = new Date();
    const expectedToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    assert.equal(getCurrentSystemIsoDate(), expectedToday);
  });
});

