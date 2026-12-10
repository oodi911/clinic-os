import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateAgeFromDob,
  canAccessAdminSettings,
  canAccessBillingData,
  canAccessCashier,
  canAccessCustody,
  canAccessFinancials,
  canAccessScreen,
  canAccessTechnicalMonitoring,
  canCloseCustody,
  canCollectPayments,
  canCreateInvoices,
  canIssueRefunds,
  canManageClinicalRecords,
  canManageSuperAdminBillingSettings,
  canViewPatientBilling,
  computeCustodyDeltaFromAllocations,
  computeCustodyReconciliation,
  computeFinancialSummary,
  computeFinancialSummaryByCurrency,
  computeInvoiceDiscount,
  computeTotalCustodyBalance,
  computeUpdatedInvoiceTotals,
  findActiveOpenCustodyAccount,
  getDefaultScreenForRole,
  getPatientTodaysSessions,
  validateHandoverInput,
  validatePaymentInput,
  validateRefundInput,
  validateSplitPayment,
} from './clinicLogic';
import { addCurrency, fromCents, subtractCurrency, toCents } from './money';
import { sanitizeTelemetryText } from '../services/monitoringService';
import type {
  CashCustodyAccount,
  Invoice,
  PaymentAllocation,
  PaymentTransaction,
  ScreenId,
  TreatmentSession,
  UserRole,
} from '../types/clinic';

test('integer-cent monetary arithmetic avoids floating-point drift and $0.01 overpayment', () => {
  assert.equal(addCurrency(0.1, 0.2), 0.3);
  assert.equal(subtractCurrency(120, 40.35), 79.65);
  assert.equal(toCents(19.99), 1999);
  assert.equal(fromCents(1999), 19.99);

  // Overpayment by $0.01 must be strictly rejected
  const overpayErrors = validatePaymentInput({
    invoiceId: 'inv-1',
    amount: '100.01',
    maxAmount: 100.0,
  });
  assert.ok(overpayErrors.amount);

  // Exact remaining balance succeeds
  const exactErrors = validatePaymentInput({
    invoiceId: 'inv-1',
    amount: '100.00',
    maxAmount: 100.0,
  });
  assert.equal(Object.keys(exactErrors).length, 0);

  // Partial -> Paid -> Partial -> Refunded transitions
  const baseInvoice: Invoice = {
    id: 'inv-1',
    invoiceNumber: 'INV-2026-001',
    patientId: 'p-1',
    issuedDate: '2026-11-17',
    description: '6-Session Rehab Package',
    totalAmount: 300,
    paidAmount: 0,
    status: 'Unpaid',
  };
  const partialInv = computeUpdatedInvoiceTotals(baseInvoice, 120.55, 'Payment');
  assert.equal(partialInv.paidAmount, 120.55);
  assert.equal(partialInv.status, 'Partial');

  const paidInv = computeUpdatedInvoiceTotals(partialInv, 179.45, 'Payment');
  assert.equal(paidInv.paidAmount, 300);
  assert.equal(paidInv.status, 'Paid');

  const partialAfterRefund = computeUpdatedInvoiceTotals(paidInv, 50, 'Refund');
  assert.equal(partialAfterRefund.paidAmount, 250);
  assert.equal(partialAfterRefund.status, 'Partial');

  const fullyRefunded = computeUpdatedInvoiceTotals(partialAfterRefund, 250, 'Refund');
  assert.equal(fullyRefunded.paidAmount, 0);
  assert.equal(fullyRefunded.status, 'Refunded');
});

test('validateRefundInput enforces Option A (Cash drawer balance) vs Option B (InstaPay proof)', () => {
  // Option A: Cash refund requires an active open drawer with sufficient expected cash
  const noDrawerCashErr = validateRefundInput({
    invoiceId: 'inv-1',
    amount: '50',
    refundableBalance: 100,
    refundChannel: 'Cash',
    hasInstaPayProof: false,
    activeOpenDrawerExpectedCash: null,
    notes: 'Patient requested refund',
  });
  assert.ok(noDrawerCashErr.channel);

  const insufficientDrawerCashErr = validateRefundInput({
    invoiceId: 'inv-1',
    amount: '85',
    refundableBalance: 100,
    refundChannel: 'Cash',
    hasInstaPayProof: false,
    activeOpenDrawerExpectedCash: 80,
    notes: 'Patient requested refund',
  });
  assert.ok(insufficientDrawerCashErr.amount);

  const validCashRefund = validateRefundInput({
    invoiceId: 'inv-1',
    amount: '80',
    refundableBalance: 100,
    refundChannel: 'Cash',
    hasInstaPayProof: false,
    activeOpenDrawerExpectedCash: 80,
    notes: 'Cancelled remaining session',
  });
  assert.equal(Object.keys(validCashRefund).length, 0);

  // Option B: InstaPay refund requires screenshot proof, does not depend on Cash drawer
  const missingProofErr = validateRefundInput({
    invoiceId: 'inv-1',
    amount: '95',
    refundableBalance: 100,
    refundChannel: 'InstaPay',
    hasInstaPayProof: false,
    activeOpenDrawerExpectedCash: 0,
    notes: 'Transfer back to patient bank',
  });
  assert.ok(missingProofErr.proof);

  const validInstaPayRefund = validateRefundInput({
    invoiceId: 'inv-1',
    amount: '95',
    refundableBalance: 100,
    refundChannel: 'InstaPay',
    hasInstaPayProof: true,
    activeOpenDrawerExpectedCash: null,
    notes: 'InstaPay refund executed',
  });
  assert.equal(Object.keys(validInstaPayRefund).length, 0);
});

test('custody reconciliation and handover validation compute exact cash ledger balances', () => {
  const rec = computeCustodyReconciliation({
    openingBalance: 100,
    cashCollections: 245.75,
    cashReceivedFromHandover: 50,
    cashRefunds: 40.25,
    cashHandedOver: 120,
    actualCountedCash: 235.5,
  });
  assert.equal(rec.expectedCash, 235.5);
  assert.equal(rec.variance, 0);
  assert.equal(rec.reconciliationState, 'Balanced');

  const surplusRec = computeCustodyReconciliation({
    openingBalance: 100,
    cashCollections: 50,
    cashReceivedFromHandover: 0,
    cashRefunds: 10,
    cashHandedOver: 20,
    actualCountedCash: 125,
  });
  assert.equal(surplusRec.expectedCash, 120);
  assert.equal(surplusRec.variance, 5);
  assert.equal(surplusRec.reconciliationState, 'Surplus');

  const shortageRec = computeCustodyReconciliation({
    openingBalance: 100,
    cashCollections: 50,
    cashReceivedFromHandover: 0,
    cashRefunds: 10,
    cashHandedOver: 20,
    actualCountedCash: 112.5,
  });
  assert.equal(shortageRec.expectedCash, 120);
  assert.equal(shortageRec.variance, -7.5);
  assert.equal(shortageRec.reconciliationState, 'Shortage');

  // Handover rejects negative amount or amount exceeding drawer expected cash
  const negHandover = validateHandoverInput({
    fromEmployeeId: 'emp-1',
    toEmployeeId: 'emp-3',
    amount: '10',
    actualAmount: '-5',
    availableExpectedCash: 120,
  });
  assert.ok(negHandover.actualAmount);

  const overHandover = validateHandoverInput({
    fromEmployeeId: 'emp-1',
    toEmployeeId: 'emp-3',
    amount: '150',
    actualAmount: '120.01',
    availableExpectedCash: 120,
  });
  assert.ok(overHandover.actualAmount);

  const sameEmployeeErr = validateHandoverInput({
    fromEmployeeId: 'emp-1',
    toEmployeeId: 'emp-1',
    amount: '50',
    actualAmount: '50',
    availableExpectedCash: 120,
  });
  assert.ok(sameEmployeeErr.toEmployeeId);

  const accounts: CashCustodyAccount[] = [
    {
      id: 'acc-1',
      employeeId: 'emp-1',
      employeeName: 'Layla Hassan',
      role: 'Receptionist & Cashier',
      date: '2026-11-17',
      openingBalance: 100,
      cashCollections: 200,
      cashRefunds: 30,
      cashReceivedFromHandover: 25,
      cashHandedOver: 50,
      actualCountedCash: null,
      status: 'Open',
    },
    {
      id: 'acc-2',
      employeeId: 'emp-3',
      employeeName: 'Dr. Clara Chen',
      role: 'Clinic Owner',
      date: '2026-11-17',
      openingBalance: 0,
      cashCollections: 0,
      cashRefunds: 0,
      cashReceivedFromHandover: 50,
      cashHandedOver: 0,
      actualCountedCash: 50,
      status: 'Closed',
    },
  ];
  assert.equal(computeTotalCustodyBalance(accounts), 295);
  assert.equal(findActiveOpenCustodyAccount(accounts, 'emp-1')?.id, 'acc-1');
  assert.equal(findActiveOpenCustodyAccount(accounts, 'emp-3'), null);
});

test('computeFinancialSummary reconciles Cash vs InstaPay refunds cleanly', () => {
  const invoices: Invoice[] = [
    {
      id: 'i1',
      invoiceNumber: 'INV-2026-01',
      patientId: 'p1',
      issuedDate: '2026-11-17',
      description: 'Package',
      totalAmount: 300,
      paidAmount: 200,
      status: 'Partial',
    },
    {
      id: 'i2',
      invoiceNumber: 'INV-2026-02',
      patientId: 'p2',
      issuedDate: '2026-11-17',
      description: 'Single Session',
      totalAmount: 100,
      paidAmount: 0,
      status: 'Refunded',
    },
  ];
  const txs: PaymentTransaction[] = [
    {
      id: 'tx1',
      receiptNumber: 'RCP-1',
      invoiceId: 'i1',
      patientId: 'p1',
      date: '2026-11-17',
      timestamp: '10:00',
      amount: 150,
      method: 'Cash',
      type: 'Payment',
      collectedByEmployeeId: 'emp-1',
      notes: '',
    },
    {
      id: 'tx2',
      receiptNumber: 'RCP-2',
      invoiceId: 'i1',
      patientId: 'p1',
      date: '2026-11-17',
      timestamp: '11:00',
      amount: 100,
      method: 'Card',
      type: 'Payment',
      collectedByEmployeeId: 'emp-1',
      notes: '',
    },
    {
      id: 'tx3',
      receiptNumber: 'RFD-1',
      invoiceId: 'i1',
      patientId: 'p1',
      date: '2026-11-17',
      timestamp: '12:00',
      amount: 30,
      method: 'Cash',
      type: 'Refund',
      refundChannel: 'Cash',
      collectedByEmployeeId: 'emp-1',
      notes: 'Cash refund',
    },
    {
      id: 'tx4',
      receiptNumber: 'RFD-2',
      invoiceId: 'i1',
      patientId: 'p1',
      date: '2026-11-17',
      timestamp: '13:00',
      amount: 20,
      method: 'Bank Transfer',
      type: 'Refund',
      refundChannel: 'InstaPay',
      collectedByEmployeeId: 'emp-1',
      notes: 'InstaPay refund',
    },
  ];

  const summary = computeFinancialSummary(invoices, txs, '2026-11-17', '2026-11');
  assert.equal(summary.grossRevenue, 250);
  assert.equal(summary.refundsTotal, 50);
  assert.equal(summary.cashRefundsTotal, 30);
  assert.equal(summary.instaPayRefundsTotal, 20);
  assert.equal(summary.netRevenue, 200);
  assert.equal(summary.outstandingBalance, 100); // excludes Refunded i2
  assert.equal(summary.byMethod.Cash, 120);
  assert.equal(summary.byMethod.Card, 100);
  assert.equal(summary.byMethod['Bank Transfer'], -20);
});

test('strict RBAC matrix enforces owner, receptionist, and therapist boundaries', () => {
  const allScreens: ScreenId[] = [
    'reception',
    'appointments',
    'patients',
    'sessions',
    'cashier',
    'custody',
    'financials',
    'settings',
    'monitoring',
  ];

  const roles: UserRole[] = ['owner', 'receptionist', 'therapist'];

  for (const role of roles) {
    assert.equal(canAccessScreen(role, 'reception'), true);
    assert.equal(canAccessScreen(role, 'appointments'), true);
    assert.equal(canAccessScreen(role, 'patients'), true);
    assert.equal(canAccessScreen(role, 'sessions'), true);
    assert.equal(canAccessScreen(role, 'settings'), true);
  }

  // Owner sees everything
  for (const screen of allScreens) {
    assert.equal(canAccessScreen('owner', screen), true);
  }
  assert.equal(canCloseCustody('owner'), true);
  assert.equal(canAccessAdminSettings('owner'), true);
  assert.equal(canAccessTechnicalMonitoring('owner'), true);

  // Receptionist sees Cashier/Custody/Financials, NOT Monitoring or Owner Admin
  assert.equal(canAccessScreen('receptionist', 'cashier'), true);
  assert.equal(canAccessScreen('receptionist', 'custody'), true);
  assert.equal(canAccessScreen('receptionist', 'financials'), true);
  assert.equal(canAccessScreen('receptionist', 'monitoring'), false);
  assert.equal(canCloseCustody('receptionist'), false);
  assert.equal(canAccessAdminSettings('receptionist'), false);
  assert.equal(canAccessTechnicalMonitoring('receptionist'), false);
  assert.equal(canViewPatientBilling('receptionist'), true);
  assert.equal(canCollectPayments('receptionist'), true);
  assert.equal(canCreateInvoices('receptionist'), true);
  assert.equal(canIssueRefunds('receptionist'), true);

  // Therapist blocked from all financial & monitoring screens and actions
  assert.equal(canAccessScreen('therapist', 'cashier'), false);
  assert.equal(canAccessScreen('therapist', 'custody'), false);
  assert.equal(canAccessScreen('therapist', 'financials'), false);
  assert.equal(canAccessScreen('therapist', 'monitoring'), false);
  assert.equal(canAccessCashier('therapist'), false);
  assert.equal(canAccessFinancials('therapist'), false);
  assert.equal(canAccessCustody('therapist'), false);
  assert.equal(canCloseCustody('therapist'), false);
  assert.equal(canAccessAdminSettings('therapist'), false);
  assert.equal(canAccessTechnicalMonitoring('therapist'), false);
  assert.equal(canViewPatientBilling('therapist'), false);
  assert.equal(canCollectPayments('therapist'), false);
  assert.equal(canCreateInvoices('therapist'), false);
  assert.equal(canIssueRefunds('therapist'), false);
});

test('getPatientTodaysSessions filters by patient/date, deduplicates, and sorts newest first', () => {
  const sessions: TreatmentSession[] = [
    {
      id: 's1',
      appointmentId: 'a1',
      patientId: 'p1',
      therapistId: 't1',
      date: '2026-11-17',
      startTime: '09:00',
      endTime: '09:45',
      visitType: 'In-Clinic',
      room: 'Room 1',
      painScoreBefore: 6,
      painScoreAfter: 4,
      treatmentDetails: 'Manual therapy',
      therapistNotes: 'ROM 80',
      patientProgress: 'Improving',
      followUpRecommendation: 'Bridges',
      status: 'completed',
    },
    {
      id: 's1', // duplicate ID should be deduplicated
      appointmentId: 'a1',
      patientId: 'p1',
      therapistId: 't1',
      date: '2026-11-17',
      startTime: '09:00',
      endTime: '09:45',
      visitType: 'In-Clinic',
      room: 'Room 1',
      painScoreBefore: 6,
      painScoreAfter: 4,
      treatmentDetails: 'Manual therapy',
      therapistNotes: 'ROM 80',
      patientProgress: 'Improving',
      followUpRecommendation: 'Bridges',
      status: 'completed',
    },
    {
      id: 's2',
      appointmentId: 'a2',
      patientId: 'p1',
      therapistId: 't1',
      date: '2026-11-17',
      startTime: '14:00',
      visitType: 'In-Clinic',
      room: 'Room 2',
      painScoreBefore: 5,
      painScoreAfter: 3,
      treatmentDetails: 'Cryotherapy',
      therapistNotes: 'ROM 90',
      patientProgress: 'Good',
      followUpRecommendation: 'Walk',
      status: 'in-session',
    },
    {
      id: 's3',
      appointmentId: 'a3',
      patientId: 'p1',
      therapistId: 't1',
      date: '2026-11-16',
      startTime: '15:00',
      visitType: 'In-Clinic',
      room: 'Room 1',
      painScoreBefore: 7,
      painScoreAfter: 5,
      treatmentDetails: 'Ultrasound',
      therapistNotes: 'ROM 75',
      patientProgress: 'Stable',
      followUpRecommendation: 'Stretch',
      status: 'completed',
    },
    {
      id: 's4',
      appointmentId: 'a4',
      patientId: 'p2',
      therapistId: 't1',
      date: '2026-11-17',
      startTime: '16:00',
      visitType: 'Home Visit',
      room: 'Home Visit',
      painScoreBefore: 4,
      painScoreAfter: 2,
      treatmentDetails: 'PT',
      therapistNotes: 'ROM 95',
      patientProgress: 'Great',
      followUpRecommendation: 'Squats',
      status: 'completed',
    },
  ];

  const todays = getPatientTodaysSessions(sessions, 'p1', '2026-11-17');
  assert.equal(todays.length, 2);
  assert.equal(todays[0].id, 's2'); // 14:00 newest first
  assert.equal(todays[1].id, 's1'); // 09:45 second
});

test('sanitizeTelemetryText redacts PHI, base64 images, tokens, passwords, cards, phones, and emails', () => {
  const dirty =
    'Auth failed for sara.ali@clinic.org with password=SuperSecret99! Bearer eyJhbGciOi.12345.sig phone +20 100 555 8899 card 4532 1234 5678 9012 payload data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA';
  const cleaned = sanitizeTelemetryText(dirty);

  assert.equal(cleaned.includes('sara.ali@clinic.org'), false);
  assert.equal(cleaned.includes('SuperSecret99'), false);
  assert.equal(cleaned.includes('eyJhbGciOi'), false);
  assert.equal(cleaned.includes('555 8899'), false);
  assert.equal(cleaned.includes('4532 1234'), false);
  assert.equal(cleaned.includes('iVBORw0KGgo'), false);
  assert.ok(cleaned.includes('[REDACTED_EMAIL]'));
  assert.ok(cleaned.includes('password=[REDACTED]'));
  assert.ok(cleaned.includes('Bearer [REDACTED_TOKEN]'));
  assert.ok(cleaned.includes('[REDACTED_IMAGE_DATA]'));
});

test('calculateAgeFromDob computes exact age across birthday boundaries and rejects invalid input', () => {
  assert.equal(calculateAgeFromDob('1990-11-15', '2026-11-14'), 35);
  assert.equal(calculateAgeFromDob('1990-11-14', '2026-11-14'), 36);
  assert.equal(calculateAgeFromDob('', '2026-11-14'), null);
  assert.equal(calculateAgeFromDob('2030-01-01', '2026-11-14'), null);
});

test('computeInvoiceDiscount computes fixed and percentage discounts accurately and caps to subtotal', () => {
  const pct = computeInvoiceDiscount({
    subtotal: 2000,
    discountType: 'percent',
    discountValue: 10,
  });
  assert.equal(pct.discountAmount, 200);
  assert.equal(pct.finalTotal, 1800);

  const fixed = computeInvoiceDiscount({
    subtotal: 950,
    discountType: 'fixed',
    discountValue: 50,
  });
  assert.equal(fixed.discountAmount, 50);
  assert.equal(fixed.finalTotal, 900);

  const capped = computeInvoiceDiscount({
    subtotal: 500,
    discountType: 'fixed',
    discountValue: 900,
  });
  assert.equal(capped.discountAmount, 500);
  assert.equal(capped.finalTotal, 0);

  const zeroOrNeg = computeInvoiceDiscount({
    subtotal: 500,
    discountType: 'fixed',
    discountValue: -20,
  });
  assert.equal(zeroOrNeg.discountAmount, 0);
  assert.equal(zeroOrNeg.finalTotal, 500);
});

test('validateSplitPayment and computeCustodyDeltaFromAllocations isolate cash portion cleanly', () => {
  const nonCashAllocations: PaymentAllocation[] = [
    {
      methodCode: 'InstaPay',
      methodNameEn: 'InstaPay',
      methodNameAr: 'إنستاباي',
      isCash: false,
      amount: 950,
    },
  ];

  // Non-cash only payment succeeds even when Cash drawer is closed
  const nonCashErr = validateSplitPayment({
    allocations: nonCashAllocations,
    remainingDue: 950,
    hasOpenCashDrawer: false,
  });
  assert.equal(nonCashErr, null);
  assert.equal(computeCustodyDeltaFromAllocations(nonCashAllocations), 0);

  // Mixed Cash + InstaPay requires open cash drawer and isolates cash portion
  const mixedAllocations: PaymentAllocation[] = [
    {
      methodCode: 'Cash',
      methodNameEn: 'Cash',
      methodNameAr: 'نقدي',
      isCash: true,
      amount: 350.25,
    },
    {
      methodCode: 'InstaPay',
      methodNameEn: 'InstaPay',
      methodNameAr: 'إنستاباي',
      isCash: false,
      amount: 599.75,
    },
  ];

  const mixedNoDrawerErr = validateSplitPayment({
    allocations: mixedAllocations,
    remainingDue: 950,
    hasOpenCashDrawer: false,
  });
  assert.ok(mixedNoDrawerErr);

  const mixedValidErr = validateSplitPayment({
    allocations: mixedAllocations,
    remainingDue: 950,
    hasOpenCashDrawer: true,
  });
  assert.equal(mixedValidErr, null);
  assert.equal(computeCustodyDeltaFromAllocations(mixedAllocations), 350.25);

  // Rejects overpayment
  const overpayErr = validateSplitPayment({
    allocations: mixedAllocations,
    remainingDue: 900,
    hasOpenCashDrawer: true,
  });
  assert.ok(overpayErr);
});

test('computeFinancialSummaryByCurrency keeps EGP and USD totals strictly segregated', () => {
  const invoices: Invoice[] = [
    {
      id: 'inv-usd',
      invoiceNumber: 'INV-USD-1',
      patientId: 'p1',
      currency: 'USD',
      description: 'Legacy USD',
      totalAmount: 100,
      paidAmount: 100,
      status: 'Paid',
      issuedDate: '2026-11-14',
    },
    {
      id: 'inv-egp',
      invoiceNumber: 'INV-EGP-1',
      patientId: 'p2',
      currency: 'EGP',
      description: 'Active EGP',
      subtotalAmount: 1000,
      discountAmount: 50,
      totalAmount: 950,
      paidAmount: 950,
      status: 'Paid',
      issuedDate: '2026-11-14',
    },
  ];
  const txs: PaymentTransaction[] = [
    {
      id: 'tx-usd',
      receiptNumber: 'RCP-U1',
      invoiceId: 'inv-usd',
      patientId: 'p1',
      currency: 'USD',
      amount: 100,
      method: 'Cash',
      type: 'Payment',
      date: '2026-11-14',
      timestamp: '09:00',
      collectedByEmployeeId: 'emp-1',
      notes: '',
    },
    {
      id: 'tx-egp',
      receiptNumber: 'RCP-E1',
      invoiceId: 'inv-egp',
      patientId: 'p2',
      currency: 'EGP',
      amount: 950,
      method: 'Split',
      allocations: [
        {
          methodCode: 'Cash',
          methodNameEn: 'Cash',
          methodNameAr: 'نقدي',
          isCash: true,
          amount: 350,
        },
        {
          methodCode: 'InstaPay',
          methodNameEn: 'InstaPay',
          methodNameAr: 'إنستاباي',
          isCash: false,
          amount: 600,
        },
      ],
      type: 'Payment',
      date: '2026-11-14',
      timestamp: '10:00',
      collectedByEmployeeId: 'emp-1',
      notes: '',
    },
  ];

  const byCurrency = computeFinancialSummaryByCurrency(invoices, txs, '2026-11-14', '2026-11');
  assert.equal(byCurrency.EGP.grossRevenue, 950);
  assert.equal(byCurrency.EGP.byMethod.Cash, 350);
  assert.equal(byCurrency.EGP.byMethod.InstaPay, 600);
  assert.equal(byCurrency.USD.grossRevenue, 100);
  assert.equal(byCurrency.USD.byMethod.Cash, 100);
});

test('admin role permissions bridge operations without crossing Super Admin boundaries', () => {
  assert.equal(canAccessScreen('admin', 'cashier'), true);
  assert.equal(canAccessScreen('admin', 'custody'), true);
  assert.equal(canAccessScreen('admin', 'financials'), true);
  assert.equal(canAccessScreen('admin', 'monitoring'), true);
  assert.equal(canCloseCustody('admin'), true);
  assert.equal(canAccessAdminSettings('admin'), true);
  assert.equal(canAccessTechnicalMonitoring('admin'), true);
  assert.equal(canManageSuperAdminBillingSettings('admin'), false);
  assert.equal(canManageSuperAdminBillingSettings('owner'), true);
});

test('dedicated cashier role is strictly scoped to authorized cashier and own-custody workflows', () => {
  // Allowed screens
  assert.equal(canAccessScreen('cashier', 'cashier'), true);
  assert.equal(canAccessScreen('cashier', 'custody'), true);
  assert.equal(canAccessScreen('cashier', 'settings'), true);
  assert.equal(getDefaultScreenForRole('cashier'), 'overview');

  // Denied screens
  assert.equal(canAccessScreen('cashier', 'reception'), false);
  assert.equal(canAccessScreen('cashier', 'appointments'), false);
  assert.equal(canAccessScreen('cashier', 'patients'), false);
  assert.equal(canAccessScreen('cashier', 'sessions'), false);
  assert.equal(canAccessScreen('cashier', 'financials'), false);
  assert.equal(canAccessScreen('cashier', 'monitoring'), false);

  // Allowed billing & own-drawer actions
  assert.equal(canAccessCashier('cashier'), true);
  assert.equal(canAccessBillingData('cashier'), true);
  assert.equal(canAccessCustody('cashier'), true);
  assert.equal(canViewPatientBilling('cashier'), true);
  assert.equal(canCollectPayments('cashier'), true);
  assert.equal(canCreateInvoices('cashier'), true);

  // Denied elevated, refund, executive financial, and clinical actions
  assert.equal(canAccessFinancials('cashier'), false);
  assert.equal(canIssueRefunds('cashier'), false);
  assert.equal(canCloseCustody('cashier'), false);
  assert.equal(canAccessAdminSettings('cashier'), false);
  assert.equal(canManageSuperAdminBillingSettings('cashier'), false);
  assert.equal(canAccessTechnicalMonitoring('cashier'), false);
  assert.equal(canManageClinicalRecords('cashier'), false);

  // Existing roles retain their default landing screen and clinical privileges
  for (const role of ['owner', 'admin', 'receptionist', 'therapist', 'doctor', 'doctor_assistant', 'hr', 'it_support', 'accountant'] as UserRole[]) {
    assert.equal(getDefaultScreenForRole(role), 'overview');
    assert.equal(canAccessScreen(role, 'overview'), true);
  }
  assert.equal(canManageClinicalRecords('receptionist'), true);
  assert.equal(canManageClinicalRecords('therapist'), true);
});



