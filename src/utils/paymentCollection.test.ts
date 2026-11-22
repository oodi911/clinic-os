import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getPaymentErrorMessage,
  planSplitRowAddition,
  resolveInvoiceCurrency,
  validateSplitPayment,
} from './clinicLogic';
import type { Invoice, PaymentAllocation } from '../types/clinic';

const legacyInvoice: Invoice = {
  id: 'inv-legacy',
  invoiceNumber: 'INV-LEGACY-1',
  patientId: 'patient-1',
  description: 'Legacy package',
  totalAmount: 100,
  paidAmount: 0,
  status: 'Unpaid',
  issuedDate: '2026-11-19',
};

test('legacy invoice currency falls back to EGP without mutating stored invoice data', () => {
  const original = JSON.stringify(legacyInvoice);

  assert.equal(resolveInvoiceCurrency(legacyInvoice), 'EGP');
  assert.equal(resolveInvoiceCurrency(null), 'EGP');
  assert.equal(resolveInvoiceCurrency({ ...legacyInvoice, currency: 'USD' }), 'USD');
  assert.equal(JSON.stringify(legacyInvoice), original);
});

test('collection errors are actionable and never expose raw error codes to users', () => {
  const drawerMessage = getPaymentErrorMessage('ERR_NO_OPEN_CUSTODY_DRAWER', {
    locale: 'en',
    currency: 'EGP',
  });
  assert.match(drawerMessage, /Open a Cash Custody drawer/);
  assert.match(drawerMessage, /EGP/);

  const overpaymentMessage = getPaymentErrorMessage('ERR_OVERPAYMENT_REJECTED', {
    locale: 'ar',
  });
  assert.match(overpaymentMessage, /الرصيد المتبقي/);

  const unknownMessage = getPaymentErrorMessage('ERR_DATABASE_WIPES_EVERYTHING', {
    locale: 'en',
  });
  assert.doesNotMatch(unknownMessage, /ERR_/);
  assert.match(unknownMessage, /Payment could not be recorded/);
});

test('adding a split row never creates an empty or negative allocation', () => {
  const partiallyTendered = planSplitRowAddition(
    [
      { amount: '60.00' },
      { amount: '40.00' },
    ],
    100
  );
  assert.deepEqual(partiallyTendered, {
    amounts: ['30.00', '40.00'],
    newAmount: '30.00',
  });

  const fullyTendered = planSplitRowAddition([{ amount: '75.00' }], 100);
  assert.deepEqual(fullyTendered, {
    amounts: ['75.00'],
    newAmount: '25.00',
  });

  const noMoneyEntered = planSplitRowAddition([{ amount: '0' }], 0);
  assert.equal(noMoneyEntered, null);
});

test('split validation rejects zero rows, overpayment, and cash without a drawer', () => {
  const allocations: PaymentAllocation[] = [
    {
      methodCode: 'Cash',
      methodNameEn: 'Cash',
      methodNameAr: 'نقدي',
      isCash: true,
      amount: 100,
    },
    {
      methodCode: 'Card',
      methodNameEn: 'Card / POS',
      methodNameAr: 'بطاقة بنكية',
      isCash: false,
      amount: 100,
    },
  ];

  assert.match(
    validateSplitPayment({
      allocations,
      remainingDue: 100,
      hasOpenCashDrawer: true,
    }) ?? '',
    /exceeds/
  );
  assert.match(
    validateSplitPayment({
      allocations,
      remainingDue: 200,
      hasOpenCashDrawer: false,
    }) ?? '',
    /Cash Custody drawer/
  );
  assert.match(
    validateSplitPayment({
      allocations: [{ ...allocations[1], amount: 0 }],
      remainingDue: 100,
      hasOpenCashDrawer: true,
    }) ?? '',
    /greater than zero/
  );
  assert.equal(
    validateSplitPayment({
      allocations: [{ ...allocations[0], amount: 50 }, { ...allocations[1], amount: 150 }],
      remainingDue: 200,
      hasOpenCashDrawer: true,
    }),
    null
  );
});
