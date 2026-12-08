import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProfessionalDemoDataset,
  DEMO_DATASET_VERSION,
  validateDemoDatasetIntegrity,
} from './demoDataset.ts';
import {
  computeOverviewDoctorLoad,
  computeOverviewKpis,
  computeOverviewRevenueSummary,
} from '../src/utils/overviewAnalytics.ts';
import { computeCustodyReconciliation } from '../src/utils/clinicLogic.ts';

test('demo dataset passes complete relational and financial integrity checks', () => {
  const dataset = buildProfessionalDemoDataset();
  const validation = validateDemoDatasetIntegrity(dataset);

  assert.equal(
    validation.valid,
    true,
    `Expected valid demo dataset, found errors: ${validation.errors.join('; ')}`
  );
  assert.equal(dataset.version, DEMO_DATASET_VERSION);
  assert.equal(validation.counts.patients, 25);
  assert.equal(validation.counts.therapists, 4);
  assert.ok(
    validation.counts.adminReceptionCashierStaff >= 4,
    'At least 4 admin/reception/cashier staff members'
  );
  assert.ok(
    validation.counts.appointments >= 40 && validation.counts.appointments <= 60,
    `Appointments count ${validation.counts.appointments} should be 40-60`
  );
  assert.ok(
    validation.counts.sessions >= 30 && validation.counts.sessions <= 40,
    `Sessions count ${validation.counts.sessions} should be 30-40`
  );
  assert.ok(validation.counts.activePlans >= 10, 'Active treatment plans present');
  assert.ok(validation.counts.completedPlans >= 4, 'Completed treatment plans present');
  assert.ok(validation.counts.splitPayments >= 3, 'Split payments present');
  assert.ok(validation.counts.refunds >= 2, 'Cash and InstaPay refunds present');
  assert.ok(validation.counts.custodyAccounts >= 5, 'Open and closed cash custody accounts present');
  assert.ok(validation.counts.handovers >= 3, 'Cash handover records present');
  assert.ok(validation.counts.collectionRequests >= 5, 'Collection requests present');
  assert.ok(validation.counts.auditLogs >= 12, 'Audit log entries present');
  assert.ok(validation.counts.technicalIssues >= 4, 'Technical monitoring issues present');
});

test('demo dataset covers all required invoice statuses, payment channels, and refund channels', () => {
  const dataset = buildProfessionalDemoDataset();
  const statuses = new Set(dataset.invoices.map((i) => i.status));
  assert.ok(statuses.has('Paid'));
  assert.ok(statuses.has('Partial'));
  assert.ok(statuses.has('Unpaid'));
  assert.ok(statuses.has('Refunded'));

  const methods = new Set(dataset.transactions.map((t) => t.method));
  assert.ok(methods.has('Cash'));
  assert.ok(methods.has('InstaPay'));
  assert.ok(methods.has('Card'));
  assert.ok(methods.has('Bank Transfer'));
  assert.ok(methods.has('Insurance'));
  assert.ok(methods.has('Split'));

  const refundChannels = new Set(
    dataset.transactions
      .filter((t) => t.type === 'Refund')
      .map((t) => t.refundChannel)
  );
  assert.ok(refundChannels.has('Cash'));
  assert.ok(refundChannels.has('InstaPay'));

  const discountedInvoices = dataset.invoices.filter((i) => (i.discountAmount ?? 0) > 0);
  assert.ok(discountedInvoices.length >= 3);
  for (const inv of discountedInvoices) {
    assert.ok(inv.discountReason && inv.discountReason.length > 0);
  }
});

test('demo dataset drives realistic, non-zero Overview Dashboard metrics across EGP, USD, Today, Month, and All Data', () => {
  const dataset = buildProfessionalDemoDataset();
  const refDate = dataset.referenceDate;

  const todayKpis = computeOverviewKpis({
    appointments: dataset.appointments,
    sessions: dataset.sessions,
    therapists: dataset.therapists,
    period: 'today',
    referenceDate: refDate,
  });
  assert.equal(todayKpis.appointmentsCount, 12);
  assert.equal(todayKpis.availableTherapistsCount, 2);
  assert.equal(todayKpis.waitingQueueCount, 3); // 2 waiting + 1 checked-in
  assert.equal(todayKpis.activeSessionsCount, 1);
  assert.equal(todayKpis.occupiedRoomsCount, 1);
  assert.equal(todayKpis.completedSessionsCount, 4);

  const monthEgp = computeOverviewRevenueSummary({
    invoices: dataset.invoices,
    transactions: dataset.transactions,
    period: 'month',
    referenceDate: refDate,
    currency: 'EGP',
  });
  assert.ok(monthEgp.netCollected > 50000, 'Rich EGP monthly net revenue');
  assert.ok(monthEgp.refundsTotal === 1600, 'Exact EGP monthly refunds (950 + 650)');
  assert.ok(monthEgp.uncollectedBalance > 0, 'Realistic non-zero uncollected balance');
  assert.ok(monthEgp.collectionRate > 60 && monthEgp.collectionRate < 100);
  assert.ok(monthEgp.dailySeries.length >= 8, 'Multi-day daily collected bars');
  assert.ok(monthEgp.paymentMethodMix.length >= 4, 'Multi-channel payment mix');

  const todayEgp = computeOverviewRevenueSummary({
    invoices: dataset.invoices,
    transactions: dataset.transactions,
    period: 'today',
    referenceDate: refDate,
    currency: 'EGP',
  });
  assert.ok(todayEgp.netCollected > 4000);
  assert.equal(todayEgp.refundsTotal, 650);

  const monthUsd = computeOverviewRevenueSummary({
    invoices: dataset.invoices,
    transactions: dataset.transactions,
    period: 'month',
    referenceDate: refDate,
    currency: 'USD',
  });
  assert.equal(monthUsd.netCollected, 1225); // 680 + 400 + 145
  assert.equal(monthUsd.uncollectedBalance, 280);

  const doctorLoad = computeOverviewDoctorLoad({
    appointments: dataset.appointments,
    sessions: dataset.sessions,
    therapists: dataset.therapists,
    period: 'month',
    referenceDate: refDate,
  });
  assert.equal(doctorLoad.readyCount, 2);
  assert.equal(doctorLoad.totalTherapists, 4);
  for (const d of doctorLoad.doctors) {
    assert.ok(d.completedCount >= 4, `Doctor ${d.therapist.name} has active completed sessions`);
    assert.ok(d.avgPainDelta !== null && d.avgPainDelta < 0, 'Positive VAS pain improvement');
  }

  // Verify custody states include Pending (open), Balanced (closed), and Shortage (closed)
  const states = new Set(
    dataset.custodyAccounts.map((acc) => computeCustodyReconciliation(acc).reconciliationState)
  );
  assert.ok(states.has('Pending'));
  assert.ok(states.has('Balanced'));
  assert.ok(states.has('Shortage'));
});
