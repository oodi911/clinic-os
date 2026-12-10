import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { CashCustodyAccount, FinancialMovement, PaymentSettlement, PayrollRecord, RefundRequest } from '../src/types/clinic.ts';
import { ClinicDatabase, hashPassword } from './database.ts';
import { computeCustodyReconciliation } from '../src/utils/clinicLogic.ts';
import { createClinicApp } from '../server.ts';

const at = '2026-12-09T20:00:00.000Z';

test('financial movement must be approved before it can be marked paid', (t) => {
  const db = new ClinicDatabase(':memory:', false);
  t.after(() => db.db.close());
  const movement: FinancialMovement = {
    id: 'fin-test-1',
    movementType: 'expense',
    amount: 1250,
    currency: 'EGP',
    method: 'Bank Transfer',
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

test('Egyptian demo refund request follows independent approval and issues one linked refund', (t) => {
  const db = new ClinicDatabase(':memory:', true);
  t.after(() => db.db.close());
  const requesterRow = db.getUserById('usr-reception');
  const approverRow = db.getUserById('usr-owner');
  assert.ok(requesterRow);
  assert.ok(approverRow);
  const requester = db.mapUserRow(requesterRow);
  const approver = db.mapUserRow(approverRow);
  const request: RefundRequest = {
    id: 'rfd-demo-001',
    invoiceId: 'inv-1',
    patientId: 'pat-1',
    amount: 100,
    currency: 'EGP',
    refundChannel: 'InstaPay',
    linkedPaymentId: 'tx-1',
    notes: 'Synthetic QA fixture — patient requested a partial refund.',
    idempotencyKey: 'demo-refund-inv-1-100',
    proofAttachment: {
      id: 'proof-demo-001',
      fileName: 'instapay-refund-proof.png',
      mimeType: 'image/png',
      dataUrl: 'data:image/png;base64,AA==',
      fileSize: '1 KB',
    },
    status: 'pending',
    requestedByUserId: requester.id,
    requestedByName: requester.displayName,
    requestedByEmployeeId: requester.employeeId!,
    requestedByRole: requester.role,
    requestedAt: at,
  };
  db.createRefundRequestAtomic(request);
  assert.equal(db.getRefundRequest(request.id)?.status, 'pending');
  const issued = db.issueRefundAtomic({
    actor: requester,
    approvedBy: approver,
    refundRequestId: request.id,
    deviceId: 'demo-test',
    invoiceId: request.invoiceId,
    patientId: request.patientId,
    amount: request.amount,
    refundChannel: request.refundChannel,
    notes: request.notes,
    idempotencyKey: request.idempotencyKey,
    linkedPaymentId: request.linkedPaymentId,
    proofAttachment: request.proofAttachment,
    date: '2026-12-09',
    timestamp: '20:05',
  });
  assert.equal(issued.transaction.type, 'Refund');
  assert.equal(issued.transaction.linkedPaymentId, 'tx-1');
  assert.equal(db.getRefundRequest(request.id)?.status, 'processed');
  assert.equal(db.listPaymentTransactions().filter(item => item.type === 'Refund').length, 1);
});

test('bank deposit payout stores proof evidence only when the approved movement is paid', (t) => {
  const db = new ClinicDatabase(':memory:', false);
  t.after(() => db.db.close());
  const drawer: CashCustodyAccount = {
    id: 'cust-bank-deposit-proof', employeeId: 'emp-test', employeeName: 'Test Secretary',
    role: 'Secretary', date: '2026-12-09', currency: 'EGP', openingBalance: 5000,
    cashCollections: 0, cashRefunds: 0, cashDepositedToBank: 0, cashOtherOutflows: 0,
    cashHandedOver: 0, actualCountedCash: null, status: 'Open',
  };
  db.db.prepare('INSERT INTO cash_custody_accounts (id, json, updated_at) VALUES (?, ?, ?)')
    .run(drawer.id, JSON.stringify(drawer), at);
  const movement: FinancialMovement = {
    id: 'fin-bank-deposit-proof',
    movementType: 'bank_deposit',
    amount: 4200,
    currency: 'EGP',
    method: 'Bank Deposit',
    category: 'Daily collections',
    description: 'Deposit clinic cash collections to bank',
    status: 'pending',
    requestedByUserId: 'secretary-1',
    requestedByName: 'Secretary',
    requestedAt: at,
    custodyAccountId: 'cust-bank-deposit-proof',
    evidence: [],
    notes: 'Synthetic test movement.',
  };
  db.createFinancialMovement(movement);
  const approved = db.transitionFinancialMovement({
    id: movement.id,
    nextStatus: 'approved',
    actorUserId: 'doctor-1',
    actorName: 'Doctor',
    at,
  });
  assert.equal(approved?.status, 'approved');
  assert.equal(approved?.evidence.length, 0);
  const proof = {
    id: 'proof-bank-deposit',
    fileName: 'bank-deposit-slip.pdf',
    mimeType: 'application/pdf',
    dataUrl: 'data:application/pdf;base64,AA==',
    uploadedAt: at,
    uploadedByUserId: 'secretary-1',
    uploadedByName: 'Secretary',
  };
  const paid = db.transitionFinancialMovement({
    id: movement.id,
    nextStatus: 'paid',
    actorUserId: 'secretary-1',
    actorName: 'Secretary',
    at,
    evidence: [proof],
  });
  assert.equal(paid?.status, 'paid');
  assert.equal(paid?.evidence.length, 1);
  assert.equal(paid?.evidence[0]?.fileName, 'bank-deposit-slip.pdf');
  assert.equal(db.listFinancialMovements()[0]?.evidence[0]?.mimeType, 'application/pdf');
  const updatedDrawerRow = db.db.prepare('SELECT json FROM cash_custody_accounts WHERE id = ?')
    .get(drawer.id) as { json: string };
  const updatedDrawer = JSON.parse(updatedDrawerRow.json) as CashCustodyAccount;
  assert.equal(updatedDrawer.cashDepositedToBank, 4200);
  assert.equal(computeCustodyReconciliation(updatedDrawer).expectedCash, 800);
});


test('cashier can execute an approved expense and bank deposit payout requires server-attributed proof', async (t) => {
  const db = new ClinicDatabase(':memory:', false);
  t.after(() => db.db.close());

  const insertUser = db.db.prepare(`
    INSERT INTO users
      (id, username, password_hash, role, display_name, employee_id, therapist_id, title, initials, avatar_url, is_active)
    VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL, 1)
  `);
  insertUser.run('usr-test-cashier', 'test.cashier', hashPassword('CashierTest!2026'), 'cashier', 'Test Cashier', 'emp-test-cashier', 'Clinic Cashier', 'TC');
  insertUser.run('usr-test-doctor', 'test.doctor', hashPassword('DoctorTest!2026'), 'doctor', 'Test Doctor', 'emp-test-doctor', 'Clinic Doctor', 'TD');
  const testDrawer: CashCustodyAccount = {
    id: 'cust-test-cashier', employeeId: 'emp-test-cashier', employeeName: 'Test Cashier',
    role: 'Cashier', date: '2026-12-10', currency: 'EGP', openingBalance: 2000,
    cashCollections: 0, cashRefunds: 0, cashDepositedToBank: 0, cashHandedOver: 0,
    actualCountedCash: null, status: 'Open',
  };
  db.db.prepare('INSERT INTO cash_custody_accounts (id, json, updated_at) VALUES (?, ?, ?)')
    .run(testDrawer.id, JSON.stringify(testDrawer), at);
  insertUser.run('usr-test-hr', 'test.hr', hashPassword('HrTest!2026'), 'hr', 'Test HR', 'emp-test-hr', 'Human Resources', 'TH');

  const server = http.createServer(createClinicApp(db));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;
  t.after(() => new Promise<void>((resolve, reject) => {
    server.closeAllConnections();
    server.close((error) => error ? reject(error) : resolve());
  }));

  const login = async (username: string, password: string) => {
    const response = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    assert.equal(response.status, 200);
    const payload = await response.json() as { ok: boolean };
    assert.equal(payload.ok, true);
    return (response.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  };
  const cashierCookie = await login('test.cashier', 'CashierTest!2026');
  const doctorCookie = await login('test.doctor', 'DoctorTest!2026');
  const hrCookie = await login('test.hr', 'HrTest!2026');

  const createMovement = async (movement: Record<string, unknown>) => fetch(`${baseUrl}/api/financial-movements`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cashierCookie },
    body: JSON.stringify({ movement }),
  });
  const changeStatus = async (id: string, status: string, cookie: string, evidence?: unknown[]) => fetch(
    `${baseUrl}/api/financial-movements/${encodeURIComponent(id)}/status`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ status, ...(evidence ? { evidence } : {}) }),
    }
  );

  const expenseResponse = await createMovement({
    movementType: 'expense', amount: 450, currency: 'EGP', method: 'Cash',
    category: 'Utilities', description: 'Test electricity expense',
    custodyAccountId: 'cust-test-cashier',
  });
  assert.equal(expenseResponse.status, 201);
  const expense = (await expenseResponse.json()) as { movement: { id: string } };
  assert.equal((await changeStatus(expense.movement.id, 'approved', doctorCookie)).status, 200);
  const paidExpenseResponse = await changeStatus(expense.movement.id, 'paid', cashierCookie);
  assert.equal(paidExpenseResponse.status, 200);
  const paidExpense = (await paidExpenseResponse.json()) as { movement: { status: string; paidByUserId: string } };
  assert.equal(paidExpense.movement.status, 'paid');
  assert.equal(paidExpense.movement.paidByUserId, 'usr-test-cashier');
  const expenseDrawerRow = db.db.prepare('SELECT json FROM cash_custody_accounts WHERE id = ?')
    .get('cust-test-cashier') as { json: string };
  const expenseDrawer = JSON.parse(expenseDrawerRow.json) as CashCustodyAccount;
  assert.equal(expenseDrawer.cashOtherOutflows, 450);
  assert.equal(computeCustodyReconciliation(expenseDrawer).expectedCash, 1550);

  const depositResponse = await createMovement({
    movementType: 'bank_deposit', amount: 1200, currency: 'EGP', method: 'Bank Deposit',
    category: 'Cash Deposit', description: 'Test daily bank deposit',
    recipientName: 'Clinic Main Bank Account', referenceNumber: 'DEP-TEST-1200',
    custodyAccountId: 'cust-test-cashier',
  });
  assert.equal(depositResponse.status, 201);
  const deposit = (await depositResponse.json()) as { movement: { id: string; recipientName: string; referenceNumber: string } };
  assert.equal(deposit.movement.recipientName, 'Clinic Main Bank Account');
  assert.equal(deposit.movement.referenceNumber, 'DEP-TEST-1200');
  assert.equal((await changeStatus(deposit.movement.id, 'approved', doctorCookie)).status, 200);
  const missingProof = await changeStatus(deposit.movement.id, 'paid', cashierCookie);
  assert.equal(missingProof.status, 400);
  const proof = [{
    id: 'proof-test-1', fileName: 'bank-deposit.png', mimeType: 'image/png',
    dataUrl: 'data:image/png;base64,AA==', uploadedAt: at,
    uploadedByUserId: 'spoofed-user', uploadedByName: 'Spoofed User',
  }];
  const paidDepositResponse = await changeStatus(deposit.movement.id, 'paid', cashierCookie, proof);
  assert.equal(paidDepositResponse.status, 200);
  const paidDeposit = (await paidDepositResponse.json()) as {
    movement: { status: string; evidence: Array<{ uploadedByUserId: string; uploadedByName: string }> };
  };
  assert.equal(paidDeposit.movement.status, 'paid');
  assert.equal(paidDeposit.movement.evidence[0]?.uploadedByUserId, 'usr-test-cashier');
  assert.equal(paidDeposit.movement.evidence[0]?.uploadedByName, 'Test Cashier');
  const updatedDrawerRow = db.db.prepare('SELECT json FROM cash_custody_accounts WHERE id = ?')
    .get('cust-test-cashier') as { json: string };
  const updatedDrawer = JSON.parse(updatedDrawerRow.json) as CashCustodyAccount;
  assert.equal(updatedDrawer.cashDepositedToBank, 1200);
  assert.equal(computeCustodyReconciliation(updatedDrawer).expectedCash, 350);

  const withdrawalResponse = await createMovement({
    movementType: 'withdrawal', amount: 100, currency: 'EGP', method: 'Cash',
    category: 'Petty Cash', description: 'Test cash withdrawal',
    custodyAccountId: 'cust-test-cashier',
  });
  assert.equal(withdrawalResponse.status, 201);
  const withdrawal = (await withdrawalResponse.json()) as { movement: { id: string } };
  assert.equal((await changeStatus(withdrawal.movement.id, 'approved', doctorCookie)).status, 200);
  assert.equal((await changeStatus(withdrawal.movement.id, 'paid', cashierCookie)).status, 200);
  const withdrawalDrawerRow = db.db.prepare('SELECT json FROM cash_custody_accounts WHERE id = ?')
    .get('cust-test-cashier') as { json: string };
  const withdrawalDrawer = JSON.parse(withdrawalDrawerRow.json) as CashCustodyAccount;
  assert.equal(withdrawalDrawer.cashOtherOutflows, 550);
  assert.equal(computeCustodyReconciliation(withdrawalDrawer).expectedCash, 250);

  const overdrawResponse = await createMovement({
    movementType: 'bank_deposit', amount: 900, currency: 'EGP', method: 'Bank Deposit',
    category: 'Cash Deposit', description: 'Overdraw test', custodyAccountId: 'cust-test-cashier',
  });
  assert.equal(overdrawResponse.status, 201);
  const overdraw = (await overdrawResponse.json()) as { movement: { id: string } };
  assert.equal((await changeStatus(overdraw.movement.id, 'approved', doctorCookie)).status, 200);
  const overdrawPaid = await changeStatus(overdraw.movement.id, 'paid', cashierCookie, proof);
  assert.equal(overdrawPaid.status, 409);
  const unchangedDrawerRow = db.db.prepare('SELECT json FROM cash_custody_accounts WHERE id = ?')
    .get('cust-test-cashier') as { json: string };
  const unchangedDrawer = JSON.parse(unchangedDrawerRow.json) as CashCustodyAccount;
  assert.equal(unchangedDrawer.cashDepositedToBank, 1200, 'failed deposit must not change bank deposit ledger');
  assert.equal(unchangedDrawer.cashOtherOutflows, 550, 'failed deposit must not change cash outflow ledger');

  const payrollResponse = await fetch(`${baseUrl}/api/payroll`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: hrCookie },
    body: JSON.stringify({
      payroll: {
        employeeId: 'emp-test-cashier', employeeName: 'Test Cashier',
        periodStart: '2026-12-01', periodEnd: '2026-12-31',
        baseSalary: 10000, allowances: 500, deductions: 250,
        currency: 'EGP', evidence: proof,
      },
    }),
  });
  assert.equal(payrollResponse.status, 201);
  const preparedPayroll = (await payrollResponse.json()) as { payroll: { evidence: unknown[] } };
  assert.deepEqual(preparedPayroll.payroll.evidence, [], 'client-supplied payroll proof metadata must not be trusted at preparation time');
});
