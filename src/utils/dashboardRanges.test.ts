import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAppointmentHourHistogram,
  buildAppointmentOutcomeSummary,
  buildCollectionHistogram,
  buildDashboardBuckets,
  buildDashboardRangeSummary,
  buildDashboardRangeWindow,
  buildDoctorPerformanceSummary,
  buildOpenCapacitySummary,
  buildRecordCountHistogram,
  isHistogramEmpty,
} from './dashboardRanges';
import type {
  Appointment,
  Invoice,
  Patient,
  PaymentTransaction,
  Therapist,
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

test('appointment outcome summary counts only in-range recorded statuses', () => {
  const window = buildDashboardRangeWindow('week', REFERENCE_DATE);
  const appointments = [
    { date: '2026-11-08', status: 'scheduled' },
    { date: '2026-11-09', status: 'confirmed' },
    { date: '2026-11-10', status: 'late' },
    { date: '2026-11-11', status: 'checked-in' },
    { date: '2026-11-12', status: 'waiting' },
    { date: '2026-11-13', status: 'completed' },
    { date: '2026-11-14', status: 'cancelled' },
    { date: '2026-11-07', status: 'completed' },
    { date: '2026-11-15', status: 'cancelled' },
  ] as Appointment[];

  const summary = buildAppointmentOutcomeSummary(appointments, window);

  assert.equal(summary.total, 7);
  assert.deepEqual(summary.byStatus, {
    scheduled: 1,
    confirmed: 1,
    late: 1,
    'checked-in': 1,
    waiting: 1,
    'in-session': 0,
    completed: 1,
    cancelled: 1,
  });
  assert.equal(summary.attended, 3);
  assert.equal(summary.attendanceRate, 50);
  assert.equal(summary.cancellations, 1);
  assert.equal(summary.cancellationRate, 14);
});

test('appointment outcome summary handles an empty range safely', () => {
  const window = buildDashboardRangeWindow('week', REFERENCE_DATE);
  const summary = buildAppointmentOutcomeSummary([], window);
  assert.equal(summary.total, 0);
  assert.equal(summary.attendanceRate, 0);
  assert.equal(summary.cancellationRate, 0);
});

test('hour histogram and open capacity use recorded appointments without double-counting overlaps', () => {
  const window = buildDashboardRangeWindow('week', REFERENCE_DATE);
  const appointments = [
    { date: '2026-11-08', startHour: 9, durationMinutes: 60, status: 'confirmed', room: 'Room 1' },
    { date: '2026-11-08', startHour: 9.5, durationMinutes: 60, status: 'confirmed', room: 'Room 1' },
    { date: '2026-11-09', startHour: 14, durationMinutes: 30, status: 'completed', room: 'Room 2' },
    { date: '2026-11-10', startHour: 8, durationMinutes: 30, status: 'cancelled', room: 'Room 1' },
    { date: '2026-11-07', startHour: 11, durationMinutes: 60, status: 'completed', room: 'Room 1' },
  ] as Appointment[];

  const hours = buildAppointmentHourHistogram(appointments, window);
  assert.equal(hours.find((bucket) => bucket.key === 'hour-9')?.value, 2);
  assert.equal(hours.find((bucket) => bucket.key === 'hour-14')?.value, 1);
  assert.equal(hours.find((bucket) => bucket.key === 'hour-8')?.value, 0);

  const capacity = buildOpenCapacitySummary(appointments, window);
  assert.equal(capacity.totalCapacityMinutes, 1200);
  assert.equal(capacity.bookedMinutes, 120);
  assert.equal(capacity.freeMinutes, 1080);
  assert.equal(capacity.utilizationRate, 10);
  assert.deepEqual(
    capacity.byRoom.map((room) => room.room),
    ['Room 1', 'Room 2']
  );
});

test('doctor performance attributes money only through recorded session links', () => {
  const window = buildDashboardRangeWindow('week', REFERENCE_DATE);
  const therapists = [
    { id: 'ther-1', name: 'Dr. One' },
    { id: 'ther-2', name: 'Dr. Two' },
  ] as Therapist[];
  const sessions = [
    { id: 'ses-1', therapistId: 'ther-1', date: '2026-11-08', status: 'completed' },
    { id: 'ses-2', therapistId: 'ther-2', date: '2026-11-09', status: 'completed' },
  ] as TreatmentSession[];
  const invoices = [
    {
      id: 'inv-1',
      sessionId: 'ses-1',
      issuedDate: '2026-11-08',
      totalAmount: 1000,
      paidAmount: 600,
      status: 'Partial',
    },
    {
      id: 'inv-2',
      sessionId: 'ses-2',
      issuedDate: '2026-11-09',
      totalAmount: 500,
      paidAmount: 500,
      status: 'Paid',
    },
    {
      id: 'inv-3',
      issuedDate: '2026-11-10',
      totalAmount: 300,
      paidAmount: 0,
      status: 'Unpaid',
    },
    {
      id: 'inv-4',
      sessionId: 'ses-1',
      currency: 'USD',
      issuedDate: '2026-11-11',
      totalAmount: 200,
      paidAmount: 200,
      status: 'Paid',
    },
    {
      id: 'inv-5',
      sessionId: 'ses-1',
      issuedDate: '2026-11-07',
      totalAmount: 999,
      paidAmount: 999,
      status: 'Paid',
    },
  ] as Invoice[];
  const transactions = [
    payment('pay-1', '2026-11-09', 600, 'inv-1'),
    payment('pay-2', '2026-11-10', 500, 'inv-2'),
    payment('ref-1', '2026-11-11', 50, 'inv-2', 'Refund'),
  ];

  const summary = buildDoctorPerformanceSummary({
    therapists,
    sessions,
    invoices,
    transactions,
    window,
    currency: 'EGP',
  });

  assert.equal(summary.excludedInvoiceCount, 1);
  assert.deepEqual(
    summary.entries.map((entry) => ({
      name: entry.name,
      completedSessions: entry.completedSessions,
      invoicedSales: entry.invoicedSales,
      collected: entry.collected,
      refunds: entry.refunds,
      netRecorded: entry.netRecorded,
      outstanding: entry.outstanding,
    })),
    [
      {
        name: 'Dr. One',
        completedSessions: 1,
        invoicedSales: 1000,
        collected: 600,
        refunds: 0,
        netRecorded: 600,
        outstanding: 400,
      },
      {
        name: 'Dr. Two',
        completedSessions: 1,
        invoicedSales: 500,
        collected: 500,
        refunds: 50,
        netRecorded: 450,
        outstanding: 0,
      },
    ]
  );
});
