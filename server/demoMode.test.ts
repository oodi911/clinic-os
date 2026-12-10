import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { ClinicDatabase } from './database.ts';
import { TODAY_DATE } from '../src/data/clinicSeed.ts';
import { createClinicApp } from '../server.ts';
import type { PaymentTransaction, RefundRequest } from '../src/types/clinic.ts';
import {
  DemoModeController,
  isDemoModeAllowed,
  seedIsolatedDemoDatabase,
} from './demoMode.ts';

async function startTestServer(app: ReturnType<typeof createClinicApp>) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    baseUrl,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      ),
  };
}

async function loginAs(baseUrl: string, username: string, password: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  assert.equal(res.status, 200, `Login should succeed for ${username}`);
  const cookie = res.headers.get('set-cookie') ?? '';
  return cookie.split(';')[0] ?? '';
}

test('isDemoModeAllowed hard-blocks production unless explicitly opted-in via env flag', () => {
  assert.equal(isDemoModeAllowed({ NODE_ENV: 'production' }), false);
  assert.equal(
    isDemoModeAllowed({ NODE_ENV: 'production', CLINIC_ALLOW_DEMO_MODE: 'true' }),
    true
  );
  assert.equal(
    isDemoModeAllowed({ NODE_ENV: 'production', CLINIC_DEMO_MODE: 'true' }),
    true
  );
  assert.equal(
    isDemoModeAllowed({ NODE_ENV: 'production', DEMO_MODE: 'true' }),
    true
  );
  assert.equal(isDemoModeAllowed({ NODE_ENV: 'development' }), true);
  assert.equal(isDemoModeAllowed({}), true);
});

test('production environment ignores demo mode, keeps real DB active, and returns 403 on demo mutations', async () => {
  const realDb = new ClinicDatabase(':memory:', true);
  const controller = new DemoModeController({
    realDb,
    env: { NODE_ENV: 'production' },
  });
  assert.equal(controller.isDemoAllowed(), false);
  assert.equal(controller.isDemoActive(), false);
  assert.equal(controller.getActiveDb(), realDb);

  const app = createClinicApp(realDb, controller);
  const srv = await startTestServer(app);
  try {
    const statusRes = await fetch(`${srv.baseUrl}/api/demo/status`);
    assert.equal(statusRes.status, 200);
    const status = (await statusRes.json()) as { demoMode: boolean; demoAllowed: boolean };
    assert.equal(status.demoMode, false);
    assert.equal(status.demoAllowed, false);

    const ownerCookie = await loginAs(srv.baseUrl, 'clara.chen', 'ClinicOwner!2026');
    const seedRes = await fetch(`${srv.baseUrl}/api/demo/seed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ enableDemoMode: true }),
    });
    assert.equal(seedRes.status, 403);

    const resetRes = await fetch(`${srv.baseUrl}/api/demo/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ confirmPhrase: 'RESET DEMO' }),
    });
    assert.equal(resetRes.status, 403);

    const toggleRes = await fetch(`${srv.baseUrl}/api/demo/mode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ enabled: true }),
    });
    assert.equal(toggleRes.status, 403);
  } finally {
    await srv.close();
  }
});

function getPatientIds(db: ClinicDatabase): string[] {
  return (
    db.db.prepare('SELECT id FROM patients ORDER BY id').all() as Array<{ id: string }>
  ).map((r) => r.id);
}

test('isolated demo DB serves 25 demo patients, enforces Owner/Admin RBAC, supports idempotent seed, and NEVER modifies real DB', async () => {
  const realDb = new ClinicDatabase(':memory:', true);
  const demoDb = new ClinicDatabase(':memory:', false);
  const realPatientsBefore = getPatientIds(realDb);

  const controller = new DemoModeController({
    realDb,
    demoDb,
    env: { NODE_ENV: 'development' },
    initialEnabled: true,
  });

  assert.equal(controller.isDemoActive(), true);
  assert.equal(getPatientIds(demoDb).length, 25);
  assert.deepEqual(
    getPatientIds(realDb),
    realPatientsBefore,
    'Real DB patients remain 100% untouched'
  );

  const app = createClinicApp(realDb, controller);
  const srv = await startTestServer(app);
  try {
    // 0. /api/demo/status reports live counts when demo mode is active
    const statusRes = await fetch(`${srv.baseUrl}/api/demo/status`);
    assert.equal(statusRes.status, 200);
    const statusBody = (await statusRes.json()) as {
      demoMode: boolean;
      counts?: {
        patients: number;
        appointments: number;
        sessions: number;
        invoices: number;
        financialMovements: number;
        payrollRecords: number;
        paymentSettlements: number;
        refundRequests: number;
      };
    };
    assert.equal(statusBody.demoMode, true);
    assert.equal(statusBody.counts?.patients, 25);
    assert.equal(statusBody.counts?.appointments, 52);
    assert.equal(statusBody.counts?.sessions, 35);
    assert.equal(statusBody.counts?.invoices, 33);
    assert.equal(statusBody.counts?.financialMovements, 3);
    assert.equal(statusBody.counts?.payrollRecords, 3);
    assert.equal(statusBody.counts?.paymentSettlements, 4);
    assert.equal(statusBody.counts?.refundRequests, 1);

    // Demo finance fixtures must reference real demo users and real collection sources.
    const seededUsers = new Set(
      (demoDb.db.prepare('SELECT id FROM users').all() as Array<{ id: string }>).map(row => row.id)
    );
    const seededPayments = new Map(
      (demoDb.db.prepare('SELECT id, json FROM payments').all() as Array<{ id: string; json: string }>)
        .map(row => [row.id, JSON.parse(row.json) as any])
    );
    const seededSettlements = demoDb.db.prepare('SELECT json FROM payment_settlements').all() as Array<{ json: string }>;
    for (const row of seededSettlements) {
      const settlement = JSON.parse(row.json) as {
        method: string;
        sourceTransactionIds?: string[];
        sourceAllocationRefs?: Array<{ transactionId: string; method: string; amount: number }>;
      };
      for (const transactionId of settlement.sourceTransactionIds ?? []) {
        const payment = seededPayments.get(transactionId);
        assert.ok(payment, `Settlement source ${transactionId} exists`);
        assert.equal(payment.method, settlement.method);
      }
      for (const allocation of settlement.sourceAllocationRefs ?? []) {
        const payment = seededPayments.get(allocation.transactionId);
        assert.ok(payment, `Split settlement source ${allocation.transactionId} exists`);
        const matchedAllocation = (payment.allocations ?? []).find((item: any) =>
          (item.method ?? item.methodCode) === allocation.method &&
          Math.round(Number(item.amount) * 100) === Math.round(allocation.amount * 100)
        );
        assert.ok(matchedAllocation, `Split allocation ${allocation.transactionId}/${allocation.method} matches a real payment allocation`);
      }
    }
    const seededMovements = demoDb.db.prepare('SELECT json FROM financial_movements').all() as Array<{ json: string }>;
    const demoBankDeposit = seededMovements
      .map(row => JSON.parse(row.json) as { id: string; movementType: string; custodyAccountId?: string; requestedByUserId: string })
      .find(movement => movement.movementType === 'bank_deposit');
    for (const row of seededMovements) {
      const movement = JSON.parse(row.json) as { requestedByUserId: string };
      assert.ok(seededUsers.has(movement.requestedByUserId));
    }
    assert.equal(demoBankDeposit?.custodyAccountId, 'cus-demo-01');
    const demoCashExpense = seededMovements.map(row => JSON.parse(row.json) as { movementType: string; custodyAccountId?: string })
      .find(movement => movement.movementType === 'expense');
    const demoCashWithdrawal = seededMovements.map(row => JSON.parse(row.json) as { movementType: string; custodyAccountId?: string })
      .find(movement => movement.movementType === 'withdrawal');
    assert.equal(demoCashExpense?.custodyAccountId, 'cus-demo-01');
    assert.equal(demoCashWithdrawal?.custodyAccountId, 'cus-demo-01');
    const demoDrawerRow = demoDb.db.prepare('SELECT json FROM cash_custody_accounts WHERE id = ?').get('cus-demo-01') as { json: string };
    const demoDrawer = JSON.parse(demoDrawerRow.json) as { cashOtherOutflows?: number };
    assert.equal(demoDrawer.cashOtherOutflows, 1850);
    const seededPayroll = demoDb.db.prepare('SELECT json FROM payroll_records').all() as Array<{ json: string }>;
    for (const row of seededPayroll) {
      const payroll = JSON.parse(row.json) as { preparedByUserId: string; periodStart: string; periodEnd: string };
      assert.ok(seededUsers.has(payroll.preparedByUserId));
      assert.notEqual(payroll.periodStart, '2026-11-01', 'payroll period start must move with the demo calendar');
      assert.notEqual(payroll.periodEnd, '2026-11-30', 'payroll period end must move with the demo calendar');
    }

    // 1. Non-admin roles (cashier, receptionist, therapist) are strictly blocked from seed/reset/toggle
    const nonAdminAccounts: Array<[string, string]> = [
      ['karim.cashier', 'ClinicCash!2026'],
      ['layla.hassan', 'ClinicDesk!2026'],
      ['alex.bennett', 'ClinicPT!2026'],
    ];
    for (const [username, password] of nonAdminAccounts) {
      const cookie = await loginAs(srv.baseUrl, username, password);
      const seedAttempt = await fetch(`${srv.baseUrl}/api/demo/seed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ enableDemoMode: true }),
      });
      assert.equal(seedAttempt.status, 403, `${username} must be blocked from /api/demo/seed`);

      const resetAttempt = await fetch(`${srv.baseUrl}/api/demo/reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ confirmPhrase: 'RESET DEMO' }),
      });
      assert.equal(resetAttempt.status, 403, `${username} must be blocked from /api/demo/reset`);

      const toggleAttempt = await fetch(`${srv.baseUrl}/api/demo/mode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ enabled: false }),
      });
      assert.equal(toggleAttempt.status, 403, `${username} must be blocked from /api/demo/mode`);
    }

    // 2. Clinic Admin IS authorized for idempotent seed & reset
    const adminCookie = await loginAs(srv.baseUrl, 'nadia.admin', 'ClinicAdmin!2026');
    const idempotentSeed1 = await fetch(`${srv.baseUrl}/api/demo/seed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ enableDemoMode: true }),
    });
    assert.equal(idempotentSeed1.status, 200);
    const seed1Body = (await idempotentSeed1.json()) as {
      ok: boolean;
      seededNow: boolean;
      counts?: { patients: number };
    };
    assert.equal(seed1Body.ok, true);
    assert.equal(seed1Body.seededNow, false, 'Already seeded demo DB should not duplicate rows');
    assert.equal(seed1Body.counts?.patients, 25);

    // 3. Owner requires explicit RESET DEMO phrase
    const ownerCookie = await loginAs(srv.baseUrl, 'clara.chen', 'ClinicOwner!2026');
    const invalidSettlementDate = await fetch(`${srv.baseUrl}/api/payment-settlements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({
        settlement: {
          method: 'InstaPay',
          currency: 'EGP',
          grossAmount: 100,
          fees: 0,
          settlementDate: '2026-99-99',
          sourceTransactionIds: [],
          sourceAllocationRefs: [],
          evidence: [],
        },
      }),
    });
    assert.equal(invalidSettlementDate.status, 400);
    const invalidSettlementBody = (await invalidSettlementDate.json()) as { errorCode: string };
    assert.equal(invalidSettlementBody.errorCode, 'ERR_INVALID_MANUAL_SETTLEMENT');

    const directRefund = await fetch(`${srv.baseUrl}/api/refunds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ invoiceId: 'inv-demo-24', patientId: 'pat-demo-11', amount: 250, refundChannel: 'Cash' }),
    });
    assert.equal(directRefund.status, 403);

    const cashierCookie = await loginAs(srv.baseUrl, 'karim.cashier', 'ClinicCash!2026');
    const selfRoleApproval = await fetch(`${srv.baseUrl}/api/refund-requests/rfdreq-demo-pending-01/approve`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cashierCookie },
      body: JSON.stringify({}),
    });
    assert.equal(selfRoleApproval.status, 403);

    const approvedRefund = await fetch(`${srv.baseUrl}/api/refund-requests/rfdreq-demo-pending-01/approve`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({}),
    });
    assert.equal(approvedRefund.status, 200);
    const approvedRefundBody = await approvedRefund.json() as {
      transaction: PaymentTransaction;
      request: RefundRequest;
    };
    assert.equal(approvedRefundBody.transaction.type, 'Refund');
    assert.equal(approvedRefundBody.transaction.collectedByEmployeeId, 'emp-5');
    assert.equal(approvedRefundBody.transaction.approvedByUserId, 'usr-owner');
    assert.equal(approvedRefundBody.request.status, 'processed');
    assert.equal(approvedRefundBody.transaction.receiptNumber.startsWith('RF'), true);

    const selfRefundRequest = await fetch(`${srv.baseUrl}/api/refund-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({
        invoiceId: 'inv-demo-24',
        patientId: 'pat-demo-11',
        amount: 100,
        refundChannel: 'Cash',
        linkedPaymentId: 'pay-demo-24',
        notes: 'Self-approval guard test.',
        idempotencyKey: 'demo-owner-self-approval-test',
      }),
    });
    assert.equal(selfRefundRequest.status, 201);
    const selfRequestBody = await selfRefundRequest.json() as { request: RefundRequest };
    const selfApproval = await fetch(`${srv.baseUrl}/api/refund-requests/${selfRequestBody.request.id}/approve`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({}),
    });
    assert.equal(selfApproval.status, 403);

    const badPhrase = await fetch(`${srv.baseUrl}/api/demo/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ confirmPhrase: 'WRONG' }),
    });
    assert.equal(badPhrase.status, 400);

    // 4. Mutate demo DB, then Admin resets -> demo DB restores to 25 patients, session stays valid, real DB untouched
    demoDb.db.exec("DELETE FROM patients WHERE id = 'pat-demo-25';");
    assert.equal(getPatientIds(demoDb).length, 24);

    const adminReset = await fetch(`${srv.baseUrl}/api/demo/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ confirmPhrase: 'RESET DEMO' }),
    });
    assert.equal(adminReset.status, 200);
    assert.equal(getPatientIds(demoDb).length, 25);
    assert.equal((demoDb.db.prepare('SELECT COUNT(*) AS n FROM financial_movements').get() as { n: number }).n, 3);
    assert.equal((demoDb.db.prepare('SELECT COUNT(*) AS n FROM payroll_records').get() as { n: number }).n, 3);
    assert.equal((demoDb.db.prepare('SELECT COUNT(*) AS n FROM payment_settlements').get() as { n: number }).n, 4);
    assert.equal((demoDb.db.prepare('SELECT COUNT(*) AS n FROM refund_requests').get() as { n: number }).n, 1);

    // Admin session remains valid immediately after reset
    const stateRes = await fetch(`${srv.baseUrl}/api/sync/state`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(stateRes.status, 200);
    const state = (await stateRes.json()) as { patients: unknown[]; therapists: unknown[] };
    assert.equal(state.patients.length, 25);
    assert.equal(state.therapists.length, 4);

    // Real DB is still 100% untouched
    assert.deepEqual(getPatientIds(realDb), realPatientsBefore);

    // 5. Admin toggles Demo Mode OFF -> switches seamlessly back to realDb
    const switchOff = await fetch(`${srv.baseUrl}/api/demo/mode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ enabled: false }),
    });
    assert.equal(switchOff.status, 200);
    assert.equal(controller.isDemoActive(), false);
    assert.equal(controller.getActiveDb(), realDb);

    // 6. Owner in Live Mode invokes /api/demo/seed -> switches back to Demo DB idempotently with reauthRequired
    const liveOwnerCookie = await loginAs(srv.baseUrl, 'clara.chen', 'ClinicOwner!2026');
    const reEnableRes = await fetch(`${srv.baseUrl}/api/demo/seed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: liveOwnerCookie },
      body: JSON.stringify({ enableDemoMode: true }),
    });
    assert.equal(reEnableRes.status, 200);
    const reEnableBody = (await reEnableRes.json()) as {
      ok: boolean;
      demoMode: boolean;
      reauthRequired: boolean;
    };
    assert.equal(reEnableBody.ok, true);
    assert.equal(reEnableBody.demoMode, true);
    assert.equal(reEnableBody.reauthRequired, true);
    assert.deepEqual(getPatientIds(realDb), realPatientsBefore);
  } finally {
    await srv.close();
  }
});

test('seedIsolatedDemoDatabase refuses if target path equals protectedRealDbPath', () => {
  const db = new ClinicDatabase(':memory:', false);
  // Fake a file-path collision check by calling with matching resolved paths on a stub
  const stub = Object.create(db) as ClinicDatabase;
  stub.getDatabaseFilePath = () => '/tmp/clinic-os-real-test.sqlite';
  assert.throws(
    () =>
      seedIsolatedDemoDatabase({
        demoDb: stub,
        protectedRealDbPath: '/tmp/clinic-os-real-test.sqlite',
      }),
    /ERR_DEMO_REAL_DB_PROTECTED/
  );
});

test('HTTPS login emits iframe-compatible SameSite=None; Secure; Partitioned cookie AND Bearer auth hydrates full demo state even without cookies', async () => {
  const realDb = new ClinicDatabase(':memory:', true);
  const demoDb = new ClinicDatabase(':memory:', false);
  const controller = new DemoModeController({
    realDb,
    demoDb,
    env: { NODE_ENV: 'development' },
    initialEnabled: true,
  });
  const app = createClinicApp(realDb, controller);
  const srv = await startTestServer(app);
  try {
    const loginRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-proto': 'https',
      },
      body: JSON.stringify({
        username: 'clara.chen',
        password: 'ClinicOwner!2026',
      }),
    });
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers.get('set-cookie') ?? '';
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /Secure/);
    assert.match(setCookie, /SameSite=None/);
    assert.match(setCookie, /Partitioned/);

    const loginJson = (await loginRes.json()) as {
      ok: boolean;
      session: { sessionId: string };
    };
    assert.equal(loginJson.ok, true);
    assert.ok(loginJson.session.sessionId);

    // Call /api/sync/state with Authorization: Bearer ONLY (zero Cookie header, simulating blocked iframe cookies)
    const syncRes = await fetch(`${srv.baseUrl}/api/sync/state`, {
      headers: {
        Authorization: `Bearer ${loginJson.session.sessionId}`,
      },
    });
    assert.equal(syncRes.status, 200);
    const state = (await syncRes.json()) as {
      ok: boolean;
      patients: unknown[];
      therapists: unknown[];
      appointments: Array<{ date: string }>;
      sessions: unknown[];
      invoices: unknown[];
      transactions: unknown[];
      custodyAccounts: unknown[];
    };
    assert.equal(state.ok, true);
    assert.equal(state.patients.length, 25);
    assert.equal(state.therapists.length, 4);
    assert.equal(state.appointments.length, 52);
    assert.equal(
      state.appointments.filter((a) => a.date === TODAY_DATE).length,
      12
    );
    assert.equal(state.sessions.length, 35);
    assert.equal(state.invoices.length, 33);
    assert.equal(state.transactions.length, 32);
    assert.equal(state.custodyAccounts.length, 7);
  } finally {
    await srv.close();
  }
});
