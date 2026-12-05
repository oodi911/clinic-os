import test from 'node:test';
import assert from 'node:assert/strict';
import { computeDashboardAnalytics } from './dashboardMetrics';
import {
  Appointment,
  Invoice,
  PaymentTransaction,
  Therapist,
  TreatmentSession,
} from '../types/clinic';

const THERAPISTS: Therapist[] = [
  {
    id: 'ther-1',
    name: 'Dr. Clara Chen',
    credentials: 'DPT',
    specialty: 'Orthopedic & Spine',
    role: 'Director PT',
    branch: 'Main Physiotherapy Clinic',
    status: 'in-session',
    assignedRoom: 'Room 1',
    initials: 'CC',
  },
  {
    id: 'ther-2',
    name: 'Dr. Alexander Bennett',
    credentials: 'DPT',
    specialty: 'Sports Rehab',
    role: 'Senior PT',
    branch: 'Main Physiotherapy Clinic',
    status: 'available',
    assignedRoom: 'Room 2',
    initials: 'AB',
  },
];

const APPOINTMENTS: Appointment[] = [
  {
    id: 'a-1',
    patientId: 'p-1',
    therapistId: 'ther-1',
    date: '2026-11-14',
    startHour: 9,
    durationMinutes: 45,
    room: 'Room 1',
    visitType: 'In-Clinic',
    status: 'completed',
    reason: 'Lumbar rehab',
  },
  {
    id: 'a-2',
    patientId: 'p-2',
    therapistId: 'ther-1',
    date: '2026-11-14',
    startHour: 10,
    durationMinutes: 45,
    room: 'Room 1',
    visitType: 'In-Clinic',
    status: 'cancelled',
    reason: 'Cancelled visit',
  },
  {
    id: 'a-3',
    patientId: 'p-3',
    therapistId: 'ther-2',
    date: '2026-11-14',
    startHour: 11,
    durationMinutes: 45,
    room: 'Room 2',
    visitType: 'In-Clinic',
    status: 'waiting',
    reason: 'ACL Strength',
  },
  {
    id: 'a-prev',
    patientId: 'p-4',
    therapistId: 'ther-2',
    date: '2026-11-10',
    startHour: 10,
    durationMinutes: 45,
    room: 'Room 2',
    visitType: 'In-Clinic',
    status: 'completed',
    reason: 'Follow-up',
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
    endTime: '09:45',
    visitType: 'In-Clinic',
    room: 'Room 1',
    status: 'completed',
    painScoreBefore: 7,
    painScoreAfter: 3,
    treatmentDetails: 'Manual Therapy',
    therapistNotes: 'Good response',
    patientProgress: 'Improved ROM',
    followUpRecommendation: 'Continue 3x weekly',
  },
  {
    id: 's-linked-cancelled',
    appointmentId: 'a-2',
    patientId: 'p-2',
    therapistId: 'ther-1',
    date: '2026-11-14',
    startTime: '10:00',
    visitType: 'In-Clinic',
    room: 'Room 1',
    status: 'completed',
    painScoreBefore: 8,
    painScoreAfter: 2,
    treatmentDetails: 'Cancelled visit',
    therapistNotes: 'Cancelled by patient',
    patientProgress: '',
    followUpRecommendation: '',
  },
  {
    id: 's-prev',
    appointmentId: 'a-prev',
    patientId: 'p-4',
    therapistId: 'ther-2',
    date: '2026-11-10',
    startTime: '10:00',
    endTime: '10:45',
    visitType: 'In-Clinic',
    room: 'Room 2',
    status: 'completed',
    painScoreBefore: 6,
    painScoreAfter: 4,
    treatmentDetails: 'Strength',
    therapistNotes: 'Steady progress',
    patientProgress: 'Improved stability',
    followUpRecommendation: 'Next week',
  },
];

const INVOICES: Invoice[] = [
  {
    id: 'inv-1',
    invoiceNumber: 'INV-1',
    patientId: 'p-1',
    issuedDate: '2026-11-14',
    description: 'Session 1',
    currency: 'EGP',
    totalAmount: 1000,
    paidAmount: 600,
    status: 'Partial',
  },
  {
    id: 'inv-2',
    invoiceNumber: 'INV-2',
    patientId: 'p-2',
    issuedDate: '2026-11-14',
    description: 'Unpaid Package',
    currency: 'EGP',
    totalAmount: 5000,
    paidAmount: 0,
    status: 'Unpaid',
  },
  {
    id: 'inv-usd',
    invoiceNumber: 'INV-3',
    patientId: 'p-4',
    issuedDate: '2026-11-10',
    description: 'USD Consult',
    currency: 'USD',
    totalAmount: 150,
    paidAmount: 150,
    status: 'Paid',
  },
];

const TRANSACTIONS: PaymentTransaction[] = [
  {
    id: 'tx-1',
    receiptNumber: 'REC-1',
    invoiceId: 'inv-1',
    patientId: 'p-1',
    date: '2026-11-14',
    timestamp: '2026-11-14T09:50:00.000Z',
    amount: 600,
    currency: 'EGP',
    method: 'Cash',
    type: 'Payment',
    collectedByEmployeeId: 'emp-1',
    notes: 'Split payment',
    allocations: [
      { methodCode: 'cash', methodNameEn: 'Cash', methodNameAr: 'نقدي', amount: 400, isCash: true },
      { methodCode: 'instapay', methodNameEn: 'InstaPay', methodNameAr: 'إنستاباي', amount: 200, isCash: false },
    ],
  },
  {
    id: 'tx-ref',
    receiptNumber: 'REF-1',
    invoiceId: 'inv-1',
    patientId: 'p-1',
    date: '2026-11-14',
    timestamp: '2026-11-14T11:00:00.000Z',
    amount: 100,
    currency: 'EGP',
    method: 'Cash',
    type: 'Refund',
    collectedByEmployeeId: 'emp-1',
    notes: 'Partial refund',
  },
  {
    id: 'tx-usd',
    receiptNumber: 'REC-2',
    invoiceId: 'inv-usd',
    patientId: 'p-4',
    date: '2026-11-10',
    timestamp: '2026-11-10T11:00:00.000Z',
    amount: 150,
    currency: 'USD',
    method: 'Card',
    type: 'Payment',
    collectedByEmployeeId: 'emp-1',
    notes: 'USD card payment',
  },
];

test('Dashboard analytics strictly excludes cancelled visits and never fabricates revenue from uncollected balances', () => {
  const today = computeDashboardAnalytics({
    appointments: APPOINTMENTS,
    sessions: SESSIONS,
    therapists: THERAPISTS,
    invoices: INVOICES,
    transactions: TRANSACTIONS,
    range: 'today',
    referenceDate: '2026-11-14',
  });

  // Cancelled appointment a-2 and its linked session must NOT count toward completed or active totals
  assert.equal(today.clinical.appointmentsCount, 2);
  assert.equal(today.clinical.cancelledAppointmentsCount, 1);
  assert.equal(today.clinical.completedSessionsCount, 1);
  assert.equal(today.clinical.waitingCount, 1);
  // Pain delta only from s-1 (7 - 3 = 4), NOT s-linked-cancelled (8 - 2 = 6)
  assert.equal(today.clinical.avgPainReduction, 4);
  assert.equal(today.clinical.painSampleCount, 1);

  // EGP revenue is strictly Payments (600) - Refunds (100) = 500, NOT billed (6000) or outstanding (5400)
  assert.equal(today.financials.EGP.grossPayments, 600);
  assert.equal(today.financials.EGP.refundsTotal, 100);
  assert.equal(today.financials.EGP.netCollectedRevenue, 500);
  assert.equal(today.financials.EGP.billedTotal, 6000);
  assert.equal(today.financials.EGP.outstandingBalance, 5400);
  assert.equal(today.financials.EGP.collectionRatePct, 10);

  // Split allocations reconcile cleanly with grossPayments (400 + 200 = 600)
  const mixSum = today.financials.EGP.paymentMethodMix.reduce((s, m) => s + m.amount, 0);
  assert.equal(mixSum, 600);

  // USD is 0 today (tx-usd was 2026-11-10)
  assert.equal(today.financials.USD.netCollectedRevenue, 0);
});

test('Dashboard analytics month range aggregates both dates and ranks Top Doctors accurately', () => {
  const month = computeDashboardAnalytics({
    appointments: APPOINTMENTS,
    sessions: SESSIONS,
    therapists: THERAPISTS,
    invoices: INVOICES,
    transactions: TRANSACTIONS,
    range: 'month',
    referenceDate: '2026-11-14',
  });

  assert.equal(month.clinical.completedSessionsCount, 2);
  assert.equal(month.clinical.avgPainReduction, 3);
  assert.equal(month.financials.USD.netCollectedRevenue, 150);
  assert.equal(month.financials.EGP.netCollectedRevenue, 500);

  assert.equal(month.topDoctors[0].therapistId, 'ther-2');
  assert.equal(month.topDoctors[0].completedSessions, 1);
  assert.equal(month.topDoctors[0].avgPainReduction, 2);
  assert.equal(month.topDoctors[1].therapistId, 'ther-1');
  assert.equal(month.topDoctors[1].completedSessions, 1);
  assert.equal(month.topDoctors[1].avgPainReduction, 4);
});
