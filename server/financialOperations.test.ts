import test from 'node:test';
import assert from 'node:assert/strict';
import type { FinancialMovement, PaymentSettlement, PayrollRecord } from '../src/types/clinic.ts';
import { ClinicDatabase } from './database.ts';

const at = '2026-12-09T20:00:00.000Z';

test('financial movement must be approved before it can be marked paid', (t) => {
  const db = new ClinicDatabase(':memory:', false);
  t.after(() => db.db.close());
  const movement: FinancialMovement = {
    id: 'fin-test-1',
    movementType: 'expense',
    amount: 1250,
    currency: 'EGP',
    method: 'Cash',
    category: 'Utilities',
    description: 'Electricity bill',
    status: 'pending',
    requestedByUserId: 'secretary-1',
    requestedByName: 'Secretary',
    requestedAt: at,
    evidence: [],
    notes: '',
  };
  db.createFinancialMovement(movement);
  assert.throws(
    () => db.transitionFinancialMovement({
      id: movement.id,
      nextStatus: 'paid',
      actorUserId: 'doctor-1',
      actorName: 'Doctor',
      at,
    }),
    /ERR_INVALID_FINANCIAL_TRANSITION/
  );
  const approved = db.transitionFinancialMovement({
    id: movement.id,
    nextStatus: 'approved',
    actorUserId: 'doctor-1',
    actorName: 'Doctor',
    at,
  });
  assert.equal(approved?.status, 'approved');
  assert.equal(approved?.reviewedByUserId, 'doctor-1');
  const paid = db.transitionFinancialMovement({
    id: movement.id,
    nextStatus: 'paid',
    actorUserId: 'secretary-1',
    actorName: 'Secretary',
    at,
  });
  assert.equal(paid?.status, 'paid');
  assert.equal(paid?.paidByUserId, 'secretary-1');
  assert.equal(db.listFinancialMovements().length, 1);
});

test('payroll approval and actual payout are separate persisted transitions', (t) => {
  const db = new ClinicDatabase(':memory:', false);
  t.after(() => db.db.close());
  const payroll: PayrollRecord = {
    id: 'pay-test-1',
    employeeId: 'emp-2',
    employeeName: 'Therapist',
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31',
    baseSalary: 12000,
    allowances: 1500,
    deductions: 500,
    netPay: 13000,
    currency: 'EGP',
    status: 'pending',
    preparedByUserId: 'hr-1',
    preparedByName: 'HR',
    preparedAt: at,
    evidence: [],
    notes: '',
  };
  db.createPayrollRecord(payroll);
  assert.throws(
    () => db.transitionPayrollRecord({
      id: payroll.id,
      nextStatus: 'paid',
      actorUserId: 'doctor-1',
      actorName: 'Doctor',
      at,
      paymentMethod: 'Cash',
    }),
    /ERR_INVALID_PAYROLL_TRANSITION/
  );
  const approved = db.transitionPayrollRecord({
    id: payroll.id,
    nextStatus: 'approved',
    actorUserId: 'doctor-1',
    actorName: 'Doctor',
    at,
  });
  assert.equal(approved?.status, 'approved');
  assert.equal(approved?.approvedByUserId, 'doctor-1');
  const paid = db.transitionPayrollRecord({
    id: payroll.id,
    nextStatus: 'paid',
    actorUserId: 'accountant-1',
    actorName: 'Accountant',
    at,
    paymentMethod: 'Bank Transfer',
    paymentReference: 'TRX-123',
  });
  assert.equal(paid?.status, 'paid');
  assert.equal(paid?.paymentMethod, 'Bank Transfer');
  assert.equal(paid?.paymentReference, 'TRX-123');
  assert.equal(db.listPayrollRecords().length, 1);
});

test('manual InstaPay and Visa settlements require a doctor confirmation and preserve discrepancies', (t) => {
  const db = new ClinicDatabase(':memory:', false);
  t.after(() => db.db.close());
  const settlement = db.createPaymentSettlement({
    id: 'stl-test-1',
    currency: 'EGP',
    method: 'Card',
    sourceTransactionIds: [],
    sourceAllocationRefs: [{ transactionId: 'tx-split-1', method: 'Card', amount: 1500 }],
    grossAmount: 5000,
    fees: 75,
    netAmount: 4925,
    status: 'pending',
    requestedByUserId: 'cashier-1',
    requestedByName: 'Cashier',
    requestedAt: at,
    recordedAt: at,
    referenceNumber: 'POS-445',
    batchNumber: 'BATCH-9',
    settlementDate: '2026-12-09',
    evidence: [{ id: 'evi-original', fileName: 'pos-slip.png', mimeType: 'image/png', uploadedAt: at, uploadedByUserId: 'cashier-1', uploadedByName: 'Cashier' }],
    notes: 'Paper POS report',
  });
  assert.equal(db.listPaymentSettlements().length, 1);
  assert.deepEqual(db.listPaymentSettlements()[0]?.sourceAllocationRefs, [{ transactionId: 'tx-split-1', method: 'Card', amount: 1500 }]);
  const confirmed = db.confirmPaymentSettlement({
    id: settlement.id,
    actorUserId: 'doctor-1',
    actorName: 'Doctor',
    at,
    receivedAmount: 4900,
    discrepancy: false,
    evidence: [{ id: 'evi-test', fileName: 'bank-proof.png', mimeType: 'image/png', uploadedAt: at, uploadedByUserId: 'doctor-1', uploadedByName: 'Doctor' }],
    notes: 'Bank statement shows lower amount',
  });
  assert.equal(confirmed?.status, 'discrepancy');
  assert.equal(confirmed?.receivedAmount, 4900);
  assert.equal(confirmed?.receivedByEmployeeId, 'doctor-1');
  assert.equal(confirmed?.evidence.length, 2);
  assert.equal(confirmed?.evidence[0]?.fileName, 'pos-slip.png');
  assert.equal(confirmed?.evidence[1]?.fileName, 'bank-proof.png');
  assert.throws(() => db.confirmPaymentSettlement({
    id: settlement.id,
    actorUserId: 'doctor-1',
    actorName: 'Doctor',
    at,
    receivedAmount: 4925,
    discrepancy: false,
  }), /ERR_SETTLEMENT_ALREADY_FINAL/);
});


test('manual settlement atomically prevents duplicate source transaction and split-allocation reconciliation', (t) => {
  const db = new ClinicDatabase(':memory:', false);
  t.after(() => db.db.close());
  const base: PaymentSettlement = {
    id: 'stl-unique-1',
    currency: 'EGP',
    method: 'InstaPay',
    sourceTransactionIds: ['payment-original-1'],
    sourceAllocationRefs: [],
    grossAmount: 1000,
    fees: 0,
    netAmount: 1000,
    status: 'pending',
    requestedByUserId: 'cashier-1',
    requestedByName: 'Cashier',
    requestedAt: at,
    settlementDate: '2026-12-09',
    evidence: [],
    notes: '',
  };
  db.createPaymentSettlement(base);
  assert.throws(
    () => db.createPaymentSettlement({ ...base, id: 'stl-unique-2' }),
    /ERR_SETTLEMENT_SOURCE_ALREADY_RECONCILED/
  );

  const split: PaymentSettlement = {
    ...base,
    id: 'stl-split-1',
    method: 'Card',
    sourceTransactionIds: [],
    sourceAllocationRefs: [{ transactionId: 'payment-split-1', method: 'Card', amount: 500 }],
    grossAmount: 500,
    netAmount: 500,
  };
  db.createPaymentSettlement(split);
  assert.throws(
    () => db.createPaymentSettlement({ ...split, id: 'stl-split-2' }),
    /ERR_SETTLEMENT_SOURCE_ALREADY_RECONCILED/
  );
  assert.throws(
    () => db.createPaymentSettlement({
      ...base,
      id: 'stl-split-as-whole',
      sourceTransactionIds: ['payment-split-1'],
      sourceAllocationRefs: [],
    }),
    /ERR_SETTLEMENT_SOURCE_ALREADY_RECONCILED/
  );
  assert.throws(
    () => db.createPaymentSettlement({
      ...split,
      id: 'stl-whole-as-split',
      sourceAllocationRefs: [{ transactionId: 'payment-original-1', method: 'InstaPay', amount: 500 }],
    }),
    /ERR_SETTLEMENT_SOURCE_ALREADY_RECONCILED/
  );
  assert.equal(db.listPaymentSettlements().length, 2);
});

test('payroll demo fixtures reject duplicate active payroll for the same employee and period', (t) => {
  const db = new ClinicDatabase(':memory:', false);
  t.after(() => db.db.close());
  const payroll: PayrollRecord = {
    id: 'pay-demo-therapist-dec-2026',
    employeeId: 'emp-demo-therapist',
    employeeName: 'Mariam Hassan',
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31',
    baseSalary: 18000,
    allowances: 1500,
    deductions: 750,
    netPay: 18750,
    currency: 'EGP',
    status: 'pending',
    preparedByUserId: 'hr-demo',
    preparedByName: 'Demo HR',
    preparedAt: at,
    evidence: [],
    notes: 'Synthetic QA fixture — not a real payroll record.',
  };
  db.createPayrollRecord(payroll);
  assert.throws(
    () => db.createPayrollRecord({ ...payroll, id: 'pay-demo-duplicate' }),
    /ERR_PAYROLL_PERIOD_ALREADY_EXISTS/
  );
  assert.equal(db.listPayrollRecords().length, 1);
  assert.equal(db.listPayrollRecords()[0]?.netPay, 18750);
});
