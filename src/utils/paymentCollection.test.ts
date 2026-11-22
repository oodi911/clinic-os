import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getInvoiceCollectionUiState,
  getLatestInvoicePaymentReceipt,
  getPaymentErrorMessage,
  listInvoiceTransactions,
  methodRequiresCashDrawer,
  planSplitRowAddition,
  resolveInvoiceCurrency,
  validateSplitPayment,
} from './clinicLogic';
import { DEFAULT_PAYMENT_METHODS } from '../data/clinicSeed';
import type { Invoice, PaymentAllocation, PaymentTransaction } from '../types/clinic';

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

function invoiceWith(overrides: Partial<Invoice>): Invoice {
  return { ...legacyInvoice, ...overrides };
}

test('invoice action state covers unpaid, partially paid, fully paid, refunded, and denied states', () => {
  const unpaid = getInvoiceCollectionUiState(
    invoiceWith({ totalAmount: 720, paidAmount: 0, status: 'Unpaid' }),
    { canCollect: true, hasPaymentHistory: false }
  );
  assert.equal(unpaid.canCollect, true);
  assert.equal(unpaid.isSettled, false);
  assert.equal(unpaid.remainingCents, 72000);
  assert.equal(unpaid.blockedReason, null);
  assert.equal(unpaid.canViewReceipt, false);

  const partial = getInvoiceCollectionUiState(
    invoiceWith({ totalAmount: 720, paidAmount: 200, status: 'Partial' }),
    { canCollect: true, hasPaymentHistory: true }
  );
  assert.equal(partial.canCollect, true);
  assert.equal(partial.remainingCents, 52000);
  assert.equal(partial.canViewHistory, true);

  const paid = getInvoiceCollectionUiState(
    invoiceWith({ totalAmount: 720, paidAmount: 720, status: 'Paid' }),
    { canCollect: true, hasPaymentHistory: true }
  );
  assert.equal(paid.isSettled, true);
  assert.equal(paid.canCollect, false);
  assert.equal(paid.canViewReceipt, true);
  assert.equal(paid.canViewHistory, true);
  assert.equal(paid.blockedReason, 'paid');
  assert.equal(paid.blockedErrorCode, 'ERR_INVOICE_ALREADY_PAID');
  assert.match(
    getPaymentErrorMessage(paid.blockedErrorCode ?? '', { locale: 'en' }),
    /fully paid/i
  );

  const refunded = getInvoiceCollectionUiState(
    invoiceWith({ totalAmount: 720, paidAmount: 720, status: 'Refunded' }),
    { canCollect: true, hasPaymentHistory: true }
  );
  assert.equal(refunded.canCollect, false);
  assert.equal(refunded.blockedReason, 'refunded');
  assert.equal(refunded.blockedErrorCode, 'ERR_INVOICE_REFUNDED');

  const denied = getInvoiceCollectionUiState(
    invoiceWith({ totalAmount: 720, paidAmount: 0, status: 'Unpaid' }),
    { canCollect: false, hasPaymentHistory: false }
  );
  assert.equal(denied.canCollect, false);
  assert.equal(denied.blockedReason, 'permission');
  assert.equal(denied.blockedErrorCode, 'ERR_FORBIDDEN_PAYMENT');
});

test('only Cash requires an active drawer; Card / POS and InstaPay do not', () => {
  const visible = DEFAULT_PAYMENT_METHODS.filter((method) =>
    ['Cash', 'Card', 'InstaPay'].includes(method.code)
  );
  assert.deepEqual(
    visible.map((method) => method.nameEn),
    ['Cash', 'Card / POS', 'InstaPay']
  );
  assert.equal(methodRequiresCashDrawer('Cash', DEFAULT_PAYMENT_METHODS), true);
  assert.equal(methodRequiresCashDrawer('Card', DEFAULT_PAYMENT_METHODS), false);
  assert.equal(methodRequiresCashDrawer('InstaPay', DEFAULT_PAYMENT_METHODS), false);
  assert.equal(methodRequiresCashDrawer('Unknown', DEFAULT_PAYMENT_METHODS), false);

  const allocation = (
    methodCode: string,
    methodNameEn: string,
    isCash: boolean,
    amount: number
  ): PaymentAllocation => ({
    methodCode,
    methodNameEn,
    methodNameAr: methodNameEn,
    isCash,
    amount,
  });

  assert.equal(
    validateSplitPayment({
      allocations: [allocation('Card', 'Card / POS', false, 100)],
      remainingDue: 100,
      hasOpenCashDrawer: false,
    }),
    null
  );
  assert.equal(
    validateSplitPayment({
      allocations: [allocation('InstaPay', 'InstaPay', false, 100)],
      remainingDue: 100,
      hasOpenCashDrawer: false,
    }),
    null
  );
  assert.match(
    validateSplitPayment({
      allocations: [allocation('Cash', 'Cash', true, 100)],
      remainingDue: 100,
      hasOpenCashDrawer: false,
    }) ?? '',
    /Cash Custody drawer/
  );
});

test('receipt and history helpers expose records without pointing receipts at refunds', () => {
  const payment: PaymentTransaction = {
    id: 'tx-payment',
    receiptNumber: 'RCP-1001',
    invoiceId: 'inv-legacy',
    patientId: 'patient-1',
    amount: 100,
    method: 'Card',
    type: 'Payment',
    date: '2026-11-19',
    timestamp: '2026-11-19T10:00:00.000Z',
    collectedByEmployeeId: 'emp-1',
    notes: 'Paid in full',
  };
  const refund: PaymentTransaction = {
    ...payment,
    id: 'tx-refund',
    receiptNumber: 'RCP-1002',
    amount: 20,
    type: 'Refund',
    date: '2026-11-20',
    timestamp: '2026-11-20T10:00:00.000Z',
  };
  const otherInvoicePayment: PaymentTransaction = {
    ...payment,
    id: 'tx-other',
    invoiceId: 'inv-other',
    receiptNumber: 'RCP-1003',
  };

  const history = listInvoiceTransactions(
    [payment, refund, otherInvoicePayment],
    'inv-legacy'
  );
  assert.deepEqual(
    history.map((tx) => tx.id),
    ['tx-refund', 'tx-payment']
  );
  assert.equal(getLatestInvoicePaymentReceipt([payment, refund], 'inv-legacy')?.id, 'tx-payment');

  const paidState = getInvoiceCollectionUiState(
    invoiceWith({ totalAmount: 100, paidAmount: 100, status: 'Paid' }),
    { canCollect: true, hasPaymentHistory: history.length > 0 }
  );
  assert.equal(paidState.canViewReceipt, true);
  assert.equal(paidState.canViewHistory, true);
  assert.equal(paidState.canCollect, false);
});
