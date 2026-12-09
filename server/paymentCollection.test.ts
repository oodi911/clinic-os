import test, { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { AuthUser, CashCustodyAccount, Invoice, PaymentAllocation } from '../src/types/clinic.ts';
import { createClinicApp } from '../server.ts';
import { ClinicDatabase } from './database.ts';

interface Fixture {
  db: ClinicDatabase;
  baseUrl: string;
  sessionId: string;
}

const now = () => new Date().toISOString();

const actor: AuthUser = {
  id: 'u-owner',
  username: 'owner',
  displayName: 'Owner',
  role: 'owner',
  employeeId: 'emp-1',
  title: 'Owner',
  initials: 'OW',
};

function seedLegacyInvoice(db: ClinicDatabase): Invoice {
  const invoice: Invoice = {
    id: 'inv-legacy',
    invoiceNumber: 'INV-LEGACY-1',
    patientId: 'patient-1',
    description: 'Legacy invoice without stored currency',
    totalAmount: 100,
    paidAmount: 0,
    status: 'Unpaid',
    issuedDate: '2026-11-19',
  };
  db.db
    .prepare('INSERT INTO invoices (id, invoice_number, json, updated_at) VALUES (?, ?, ?, ?)')
    .run(invoice.id, invoice.invoiceNumber, JSON.stringify(invoice), now());
  return invoice;
}

async function createApiFixture(t: TestContext): Promise<Fixture> {
  const db = new ClinicDatabase(':memory:', false);
  db.db
    .prepare(
      `INSERT INTO users (id, username, password_hash, role, display_name, employee_id, therapist_id, title, initials, avatar_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      actor.id,
      actor.username,
      'test-hash',
      actor.role,
      actor.displayName,
      'emp-1',
      null,
      actor.title,
      actor.initials,
      null
    );
  const sessionId = db.createSession(actor.id).sessionId;
  seedLegacyInvoice(db);

  const server = http.createServer(createClinicApp(db));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
    db.db.close();
  });

  return {
    db,
    baseUrl: `http://127.0.0.1:${address.port}`,
    sessionId,
  };
}

function createDbFixture(t: TestContext): ClinicDatabase {
  const db = new ClinicDatabase(':memory:', false);
  t.after(() => db.db.close());
  seedLegacyInvoice(db);
  return db;
}

const paymentBase = {
  actor,
  deviceId: 'test-device',
  invoiceId: 'inv-legacy',
  patientId: 'patient-1',
  notes: 'Phase 1 payment test',
};

test('single payment settles a legacy invoice in EGP without rewriting stored currency', (t) => {
  const db = createDbFixture(t);
  const result = db.recordPaymentAtomic({
    ...paymentBase,
    amount: 100,
    method: 'Card',
    idempotencyKey: 'idem-legacy-card',
  });

  assert.equal(result.duplicate, false);
  assert.equal(result.transaction.currency, 'EGP');
  assert.equal(result.invoice.paidAmount, 100);
  assert.equal(result.invoice.status, 'Paid');

  const stored = db.db
    .prepare('SELECT json FROM invoices WHERE id = ?')
    .get('inv-legacy') as { json: string };
  const storedInvoice = JSON.parse(stored.json) as Invoice;
  assert.equal('currency' in storedInvoice, false);
});

test('duplicate payment idempotency returns the original receipt instead of a failure', (t) => {
  const db = createDbFixture(t);
  const first = db.recordPaymentAtomic({
    ...paymentBase,
    amount: 60,
    method: 'Card',
    idempotencyKey: 'idem-duplicate-payment',
  });
  const duplicate = db.recordPaymentAtomic({
    ...paymentBase,
    amount: 999,
    method: 'InstaPay',
    idempotencyKey: 'idem-duplicate-payment',
  });

  assert.equal(first.duplicate, false);
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.transaction.id, first.transaction.id);
  assert.equal(duplicate.invoice.paidAmount, 60);
  assert.equal(
    (db.db.prepare('SELECT COUNT(*) AS count FROM payments').get() as { count: number }).count,
    1
  );
});

test('inactive payment methods are rejected on both single and split settlement', (t) => {
  const db = createDbFixture(t);
  const card = db.listPaymentMethods().find((method) => method.code === 'Card');
  assert.ok(card);
  db.togglePaymentMethod({
    actor,
    deviceId: 'test-device',
    id: card!.id,
    isActive: false,
  });

  assert.throws(
    () =>
      db.recordPaymentAtomic({
        ...paymentBase,
        amount: 50,
        method: 'Card',
        idempotencyKey: 'idem-inactive-single',
      }),
    /ERR_PAYMENT_METHOD_INACTIVE/
  );

  assert.throws(
    () =>
      db.recordSplitPaymentAtomic({
        ...paymentBase,
        allocations: [
          {
            methodCode: 'Card',
            methodNameEn: 'Card / POS',
            methodNameAr: 'بطاقة بنكية',
            isCash: false,
            amount: 50,
          },
        ],
        idempotencyKey: 'idem-inactive-split',
      }),
    /ERR_PAYMENT_METHOD_INACTIVE/
  );
});

test('split settlement validates amounts and settles exact partial payments', (t) => {
  const db = createDbFixture(t);

  assert.throws(
    () =>
      db.recordSplitPaymentAtomic({
        ...paymentBase,
        allocations: [
          {
            methodCode: 'Cash',
            methodNameEn: 'Cash',
            methodNameAr: 'نقدي',
            isCash: true,
            amount: 0,
          },
        ],
        idempotencyKey: 'idem-zero-split',
      }),
    /ERR_INVALID_PAYMENT_AMOUNT/
  );

  assert.throws(
    () =>
      db.recordSplitPaymentAtomic({
        ...paymentBase,
        allocations: [
          {
            methodCode: 'Card',
            methodNameEn: 'Card / POS',
            methodNameAr: 'بطاقة بنكية',
            isCash: false,
            amount: 100.01,
          },
        ],
        idempotencyKey: 'idem-overpay-split',
      }),
    /ERR_OVERPAYMENT_REJECTED/
  );

  const allocations: PaymentAllocation[] = [
    {
      methodCode: 'Card',
      methodNameEn: 'Card / POS',
      methodNameAr: 'بطاقة بنكية',
      isCash: false,
      amount: 40,
    },
    {
      methodCode: 'InstaPay',
      methodNameEn: 'InstaPay',
      methodNameAr: 'إنستاباي',
      isCash: false,
      amount: 60,
    },
  ];
  const result = db.recordSplitPaymentAtomic({
    ...paymentBase,
    allocations,
    idempotencyKey: 'idem-valid-split',
  });

  assert.equal(result.transaction.currency, 'EGP');
  assert.equal(result.transaction.allocations?.length, 2);
  assert.equal(result.invoice.paidAmount, 100);
  assert.equal(result.invoice.status, 'Paid');
});

test('legacy cash drawers without stored currency accept EGP cash collections', (t) => {
  const db = createDbFixture(t);
  const drawer: CashCustodyAccount = {
    id: 'drawer-legacy',
    employeeId: 'emp-1',
    employeeName: 'Owner',
    role: 'owner',
    date: '2026-11-19',
    openingBalance: 0,
    cashCollections: 0,
    cashHandedOver: 0,
    actualCountedCash: null,
    status: 'Open',
  };
  db.db
    .prepare('INSERT INTO cash_custody_accounts (id, json, updated_at) VALUES (?, ?, ?)')
    .run(drawer.id, JSON.stringify(drawer), now());

  const result = db.recordPaymentAtomic({
    ...paymentBase,
    amount: 100,
    method: 'Cash',
    idempotencyKey: 'idem-legacy-cash',
  });

  assert.equal(result.transaction.currency, 'EGP');
  assert.equal(result.updatedCustody?.cashCollections, 100);
});

test('payment API returns a safe message while keeping the machine-readable error code', async (t) => {
  const fixture = await createApiFixture(t);
  const response = await fetch(`${fixture.baseUrl}/api/payments`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: `clinic_os_session=${fixture.sessionId}`,
    },
    body: JSON.stringify({
      invoiceId: 'inv-legacy',
      patientId: 'patient-1',
      amount: 150,
      method: 'Card',
      notes: 'Overpayment must be rejected',
      idempotencyKey: 'idem-api-overpayment',
    }),
  });

  assert.equal(response.status, 400);
  const body = (await response.json()) as {
    ok: boolean;
    errorCode: string;
    error: string;
  };
  assert.equal(body.ok, false);
  assert.equal(body.errorCode, 'ERR_OVERPAYMENT_REJECTED');
  assert.notEqual(body.error, body.errorCode);
  assert.doesNotMatch(body.error, /ERR_/);
  assert.match(body.error, /remaining invoice balance/);
});


test('financial operations reject accounts without employee linkage instead of borrowing emp-1 attribution', (t) => {
  const db = createDbFixture(t);
  const unlinkedActor: AuthUser = { ...actor, id: 'u-unlinked', employeeId: undefined };
  assert.throws(() => db.recordPaymentAtomic({ ...paymentBase, actor: unlinkedActor, amount: 20, method: 'Card', idempotencyKey: 'idem-unlinked-payment' }), /ERR_EMPLOYEE_LINK_REQUIRED/);
  assert.throws(() => db.recordSplitPaymentAtomic({ ...paymentBase, actor: unlinkedActor, allocations: [{ methodCode: 'Card', methodNameEn: 'Card', methodNameAr: 'بطاقة', isCash: false, amount: 20 }], idempotencyKey: 'idem-unlinked-split' }), /ERR_EMPLOYEE_LINK_REQUIRED/);
  db.recordPaymentAtomic({ ...paymentBase, amount: 40, method: 'Card', idempotencyKey: 'idem-linked-payment-for-refund' });
  assert.throws(() => db.issueRefundAtomic({ ...paymentBase, actor: unlinkedActor, amount: 10, refundChannel: 'InstaPay', notes: 'test', idempotencyKey: 'idem-unlinked-refund', proofAttachment: { id: 'proof-unlinked', fileName: 'proof.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,dGVzdA==', fileSize: '1 KB' } }), /ERR_EMPLOYEE_LINK_REQUIRED/);
  assert.equal((db.db.prepare('SELECT COUNT(*) AS count FROM payments').get() as { count: number }).count, 1);
});


test('payments and refunds cannot be attached to a patient other than the invoice owner', (t) => {
  const db = createDbFixture(t);
  assert.throws(() => db.recordPaymentAtomic({ ...paymentBase, patientId: 'patient-other', amount: 20, method: 'Card', idempotencyKey: 'idem-wrong-patient-payment' }), /ERR_INVOICE_PATIENT_MISMATCH/);
  assert.throws(() => db.recordSplitPaymentAtomic({ ...paymentBase, patientId: 'patient-other', allocations: [{ methodCode: 'Card', methodNameEn: 'Card', methodNameAr: 'بطاقة', isCash: false, amount: 20 }], idempotencyKey: 'idem-wrong-patient-split' }), /ERR_INVOICE_PATIENT_MISMATCH/);
  db.recordPaymentAtomic({ ...paymentBase, amount: 40, method: 'Card', idempotencyKey: 'idem-correct-patient-payment' });
  assert.throws(() => db.issueRefundAtomic({ ...paymentBase, patientId: 'patient-other', amount: 10, refundChannel: 'InstaPay', notes: 'test', idempotencyKey: 'idem-wrong-patient-refund', proofAttachment: { id: 'proof-wrong-patient', fileName: 'proof.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,dGVzdA==', fileSize: '1 KB' } }), /ERR_INVOICE_PATIENT_MISMATCH/);
  assert.equal((db.db.prepare('SELECT COUNT(*) AS count FROM payments').get() as { count: number }).count, 1);
  assert.equal((db.db.prepare('SELECT COUNT(*) AS count FROM medical_attachments WHERE id = ?').get('proof-wrong-patient') as { count: number }).count, 0);
});


test('server rejects payment methods that are not configured instead of treating them as non-cash', (t) => {
  const db = createDbFixture(t);
  assert.throws(() => db.recordPaymentAtomic({ ...paymentBase, amount: 20, method: 'UnconfiguredGateway' as any, idempotencyKey: 'idem-unknown-method' }), /ERR_INVALID_PAYMENT_METHOD/);
  assert.throws(() => db.recordSplitPaymentAtomic({ ...paymentBase, allocations: [{ methodCode: 'UnconfiguredGateway', methodNameEn: 'Unknown', methodNameAr: 'غير معروف', isCash: false, amount: 20 }], idempotencyKey: 'idem-unknown-split-method' }), /ERR_INVALID_PAYMENT_METHOD/);
  assert.equal((db.db.prepare('SELECT COUNT(*) AS count FROM payments').get() as { count: number }).count, 0);
});

test('refund rejects a missing or unrelated explicitly linked original payment', (t) => {
  const db = createDbFixture(t);
  db.recordPaymentAtomic({
    ...paymentBase,
    amount: 60,
    method: 'Card',
    idempotencyKey: 'idem-refund-link-source',
  });

  const proofAttachment = {
    id: 'proof-invalid-refund-link',
    fileName: 'proof.png',
    mimeType: 'image/png',
    dataUrl: 'data:image/png;base64,dGVzdA==',
    fileSize: '1 KB',
  };
  assert.throws(
    () => db.issueRefundAtomic({
      ...paymentBase,
      amount: 10,
      refundChannel: 'InstaPay',
      notes: 'Invalid linked payment test',
      idempotencyKey: 'idem-refund-invalid-link',
      linkedPaymentId: 'payment-from-another-invoice',
      proofAttachment,
    }),
    /ERR_LINKED_PAYMENT_NOT_FOUND/
  );
  assert.equal(
    (db.db.prepare('SELECT COUNT(*) AS count FROM payments').get() as { count: number }).count,
    1
  );
  assert.equal(
    (db.db.prepare('SELECT COUNT(*) AS count FROM medical_attachments WHERE id = ?').get(proofAttachment.id) as { count: number }).count,
    0
  );
});

test('refund rejects an invoice with no recorded original payment', (t) => {
  const db = createDbFixture(t);
  const invoiceRow = db.db.prepare('SELECT json FROM invoices WHERE id = ?').get('inv-legacy') as { json: string };
  const invoice = JSON.parse(invoiceRow.json) as Invoice;
  db.db.prepare('UPDATE invoices SET json = ? WHERE id = ?').run(
    JSON.stringify({ ...invoice, paidAmount: 100, status: 'Paid' }),
    'inv-legacy'
  );
  assert.throws(
    () => db.issueRefundAtomic({
      ...paymentBase,
      amount: 10,
      refundChannel: 'InstaPay',
      notes: 'No original payment test',
      idempotencyKey: 'idem-refund-no-original',
      proofAttachment: {
        id: 'proof-no-original',
        fileName: 'proof.png',
        mimeType: 'image/png',
        dataUrl: 'data:image/png;base64,dGVzdA==',
        fileSize: '1 KB',
      },
    }),
    /ERR_REFUND_ORIGINAL_PAYMENT_NOT_FOUND/
  );
  assert.equal(
    (db.db.prepare('SELECT COUNT(*) AS count FROM payments').get() as { count: number }).count,
    0
  );
  assert.equal(
    (db.db.prepare('SELECT COUNT(*) AS count FROM medical_attachments WHERE id = ?').get('proof-no-original') as { count: number }).count,
    0
  );
});

test('refund receipt keeps the original collection code with RF prefix and unique partial-refund suffixes', (t) => {
  const db = createDbFixture(t);
  const collection = db.recordPaymentAtomic({
    ...paymentBase,
    amount: 40,
    method: 'Card',
    idempotencyKey: 'idem-refund-receipt-source',
  });
  const makeProof = (id: string) => ({
    id,
    fileName: 'refund-proof.png',
    mimeType: 'image/png',
    dataUrl: 'data:image/png;base64,dGVzdA==',
    fileSize: '1 KB',
  });
  const first = db.issueRefundAtomic({
    ...paymentBase,
    amount: 10,
    refundChannel: 'InstaPay',
    notes: 'First partial refund',
    idempotencyKey: 'idem-refund-receipt-first',
    linkedPaymentId: collection.transaction.id,
    proofAttachment: makeProof('proof-refund-first'),
  });
  const second = db.issueRefundAtomic({
    ...paymentBase,
    amount: 10,
    refundChannel: 'InstaPay',
    notes: 'Second partial refund',
    idempotencyKey: 'idem-refund-receipt-second',
    linkedPaymentId: collection.transaction.id,
    proofAttachment: makeProof('proof-refund-second'),
  });

  assert.equal(first.transaction.receiptNumber, `RF${collection.transaction.receiptNumber}`);
  assert.equal(first.transaction.originalReceiptNumber, collection.transaction.receiptNumber);
  assert.equal(second.transaction.receiptNumber, `RF${collection.transaction.receiptNumber}-02`);
  assert.equal(first.transaction.linkedPaymentId, collection.transaction.id);
  assert.ok(first.transaction.processedAt);
  assert.ok(second.transaction.processedAt);
});



test('cash handover creates an independent doctor custody ledger when no recipient drawer is open', (t) => {
  const db = createDbFixture(t);
  const source: CashCustodyAccount = {
    id: 'cust-secretary',
    employeeId: 'emp-1',
    employeeName: 'Secretary',
    role: 'Cashier',
    date: '2026-12-09',
    currency: 'EGP',
    openingBalance: 500,
    cashCollections: 1500,
    cashRefunds: 0,
    cashReceivedFromHandover: 0,
    cashHandedOver: 0,
    actualCountedCash: null,
    status: 'Open',
  };
  db.db
    .prepare('INSERT INTO cash_custody_accounts (id, json, updated_at) VALUES (?, ?, ?)')
    .run(source.id, JSON.stringify(source), now());

  const result = db.recordHandoverAtomic({
    actor,
    deviceId: 'test-device',
    idempotencyKey: 'handover-doctor-no-drawer',
    handover: {
      id: 'ho-doctor-no-drawer',
      fromEmployeeId: 'emp-1',
      fromEmployeeName: 'Secretary',
      toEmployeeId: 'emp-doctor',
      toEmployeeName: 'Clinic Doctor',
      currency: 'EGP',
      amount: 1200,
      expectedAmount: 1200,
      actualAmount: 1200,
      variance: 0,
      timestamp: now(),
      date: '2026-12-09',
      notes: 'Doctor received cash directly.',
    },
  });

  assert.equal(result.duplicate, false);
  assert.equal(result.updatedAccounts.length, 2);
  const doctorCustody = result.updatedAccounts.find((account) => account.employeeId === 'emp-doctor');
  assert.ok(doctorCustody);
  assert.equal(doctorCustody.openingBalance, 0);
  assert.equal(doctorCustody.cashReceivedFromHandover, 1200);
  assert.equal(doctorCustody.role, 'Doctor custody recipient');

  const storedSource = db.db
    .prepare('SELECT json FROM cash_custody_accounts WHERE id = ?')
    .get(source.id) as { json: string };
  assert.equal((JSON.parse(storedSource.json) as CashCustodyAccount).cashHandedOver, 1200);
});
