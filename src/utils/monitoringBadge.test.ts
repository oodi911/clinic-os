import test from 'node:test';
import assert from 'node:assert/strict';
import type { TechnicalIssue, UserRole } from '../types/clinic';
import { computeMonitoringHeaderSummary } from './monitoringBadge';

function makeIssue(
  overrides: Partial<TechnicalIssue> & { id: string }
): TechnicalIssue {
  return {
    timestamp: '2026-11-14T10:00:00.000Z',
    category: 'Runtime',
    severity: 'Low',
    module: 'test',
    description: 'Test technical issue',
    errorCode: 'ERR_TEST',
    deviceId: 'dev-1',
    status: 'Open',
    assignee: 'Unassigned',
    resolutionNotes: '',
    ...overrides,
  };
}

test('computeMonitoringHeaderSummary hides badge for unauthorized roles even when critical issues exist', () => {
  const issues = [
    makeIssue({ id: 'i-1', severity: 'Critical', status: 'Open' }),
  ];
  const unauthorized: UserRole[] = [
    'therapist',
    'doctor',
    'doctor_assistant',
    'receptionist',
    'cashier',
    'accountant',
    'hr',
  ];

  for (const role of unauthorized) {
    const res = computeMonitoringHeaderSummary(role, issues);
    assert.equal(res.visible, false, `Expected role ${role} to not see monitoring badge`);
    assert.equal(res.openCount, 0);
    assert.equal(res.highestSeverity, null);
    assert.equal(res.tone, 'none');
  }
});

test('computeMonitoringHeaderSummary shows badge for owner, admin, and it_support with severity precedence', () => {
  const issues = [
    makeIssue({ id: 'i-1', severity: 'Low', status: 'Open' }),
    makeIssue({ id: 'i-2', severity: 'Medium', status: 'Investigating' }),
    makeIssue({ id: 'i-3', severity: 'Critical', status: 'Resolved' }),
    makeIssue({ id: 'i-4', severity: 'High', status: 'Closed' }),
  ];

  for (const role of ['owner', 'admin', 'it_support'] as UserRole[]) {
    const summary = computeMonitoringHeaderSummary(role, issues);
    assert.equal(summary.visible, true);
    assert.equal(summary.openCount, 2);
    assert.equal(summary.highestSeverity, 'Medium');
    assert.equal(summary.tone, 'medium');
  }

  const withCritical = [
    ...issues,
    makeIssue({ id: 'i-5', severity: 'Critical', status: 'Open' }),
  ];
  const critSummary = computeMonitoringHeaderSummary('owner', withCritical);
  assert.equal(critSummary.openCount, 3);
  assert.equal(critSummary.highestSeverity, 'Critical');
  assert.equal(critSummary.tone, 'critical');
});

test('computeMonitoringHeaderSummary returns visible calm state when all issues are resolved', () => {
  const issues = [
    makeIssue({ id: 'i-1', severity: 'High', status: 'Resolved' }),
  ];
  const summary = computeMonitoringHeaderSummary('it_support', issues);
  assert.equal(summary.visible, true);
  assert.equal(summary.openCount, 0);
  assert.equal(summary.highestSeverity, null);
  assert.equal(summary.tone, 'none');
});
