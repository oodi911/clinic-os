import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCollectionHistogram,
  buildDashboardBuckets,
  buildDashboardRangeSummary,
  buildDashboardRangeWindow,
  buildRecordCountHistogram,
  isHistogramEmpty,
} from './dashboardRanges';
import type {
  Appointment,
  Invoice,
  Patient,
  PaymentTransaction,
  TreatmentSession,
} from '../types/clinic';

const REFERENCE_DATE = '2026-11-14';

function payment(
  id: string,
  date: string,
  amount: number,
  invoiceId = 'inv-egp',
  type: 'Payment' | 'Refund' = 'Payment'
): PaymentTransaction {
  return {
    id,
    receiptNumber: `RCP-${id}`,
    invoiceId,
    patientId: 'pat-1',
    amount,
    method: 'Card',
    type,
    date,
    timestamp: `${date}T10:00:00.000Z`,
    collectedByEmployeeId: 'emp-1',
    notes: '',
  };
}

function invoice(id: string, currency?: 'EGP' | 'USD'): Invoice {
  return {
    id,
    invoiceNumber: `INV-${id}`,
    patientId: 'pat-1',
    description: 'Rehab package',
    ...(currency ? { currency } : {}),
    totalAmount: 1000,
    paidAmount: 200,
    status: 'Partial',
    issuedDate: '2026-11-01',
  };
}

test('date windows are inclusive and anchored to the reference date', () => {
  const week = buildDashboardRangeWindow('week', REFERENCE_DATE);
  assert.equal(week.startDate, '2026-11-08');
  assert.equal(week.endDate, '2026-11-14');
  assert.equal(week.bucket, 'day');

  const month = buildDashboardRangeWindow('month', REFERENCE_DATE);
  assert.equal(month.startDate, '2026-11-01');
  assert.equal(month.endDate, '2026-11-30');
  assert.equal(month.bucket, 'day');

  const fourMonths = buildDashboardRangeWindow('four-months', REFERENCE_DATE);
  assert.equal(fourMonths.startDate, '2026-08-01');
  assert.equal(fourMonths.endDate, '2026-11-14');
  assert.equal(fourMonths.bucket, 'month');

  const leapMonth = buildDashboardRangeWindow('month', '2028-02-10');
  assert.equal(leapMonth.endDate, '2028-02-29');
});

test('buckets include empty periods and roll up four-month windows by month', () => {
  const week = buildDashboardRangeWindow('week', REFERENCE_DATE);
  assert.equal(buildDashboardBuckets(week).length, 7);

  const fourMonths = buildDashboardRangeWindow('four-months', REFERENCE_DATE);
  const buckets = buildDashboardBuckets(fourMonths);
  assert.deepEqual(
    buckets.map((bucket) => bucket.key),
    ['2026-08', '2026-09', '2026-10', '2026-11']
  );
  assert.equal(isHistogramEmpty(buckets), true);
});

test('collection histogram uses real records, separates currency, and excludes refunds', () => {
  const week = buildDashboardRangeWindow('week', REFERENCE_DATE);
  const transactions = [
    payment('p1', '2026-11-08', 100),
    payment('p2', '2026-11-08', 50),
    payment('r1', '2026-11-09', 40, 'inv-egp', 'Refund'),
    payment('p3', '2026-11-01', 900),
    payment('p4', '2026-11-14', 300, 'inv-usd'),
  ];
  const invoices = [invoice('inv-egp'), invoice('inv-usd', 'USD')];

  const buckets = buildCollectionHistogram(transactions, invoices, week, 'EGP');
  assert.equal(buckets[0].value, 150);
  assert.equal(buckets[0].count, 2);
  assert.equal(buckets[buckets.length - 1].value, 0);
  assert.equal(
    buckets.reduce((total, bucket) => total + bucket.value, 0),
    150
  );
});

test('record histograms and range summaries count only records inside the window', () => {
  const window = buildDashboardRangeWindow('month', REFERENCE_DATE);
  const appointments = [
    { date: '2026-11-02', patientId: 'pat-returning' },
    { date: '2026-10-31', patientId: 'pat-returning' },
    { date: '2026-11-30', patientId: 'pat-new' },
  ] as Appointment[];
  const sessions = [
    { date: '2026-11-03', status: 'completed', patientId: 'pat-returning' },
    { date: '2026-11-04', status: 'scheduled', patientId: 'pat-new' },
  ] as TreatmentSession[];
  const patients = [
    { id: 'pat-new', registeredAt: '2026-11-05' },
    { id: 'pat-returning', registeredAt: '2026-10-20' },
  ] as Patient[];
  const egpInvoice = invoice('inv-egp');
  const transactions = [
    payment('p1', '2026-11-06', 250),
    payment('p2', '2026-11-13', 125),
  ];

  const appointmentBuckets = buildRecordCountHistogram(appointments, window);
  assert.equal(
    appointmentBuckets.reduce((total, bucket) => total + bucket.value, 0),
    2
  );

  const summary = buildDashboardRangeSummary({
    appointments,
    sessions,
    patients,
    transactions,
    invoices: [egpInvoice],
    window,
    currency: 'EGP',
  });
  assert.deepEqual(summary, {
    collected: 375,
    paymentCount: 2,
    appointments: 2,
    completedSessions: 1,
    newPatients: 1,
    returningPatients: 1,
  });
});
