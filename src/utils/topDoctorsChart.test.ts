import test from 'node:test';
import assert from 'node:assert/strict';
import type { DoctorPerformanceEntry } from './dashboardRanges';
import { buildTopDoctorsChartEntries } from './topDoctorsChart';

function entry(overrides: Partial<DoctorPerformanceEntry> = {}): DoctorPerformanceEntry {
  return {
    therapistId: 'ther-1',
    name: 'Dr. One',
    completedSessions: 0,
    invoicedSales: 0,
    collected: 0,
    refunds: 0,
    netRecorded: 0,
    outstanding: 0,
    hasLinkedFinancialData: false,
    ...overrides,
  };
}

test('revenue slices use recorded collected values and exclude zero or negative data', () => {
  const entries = [
    entry({ therapistId: 'a', name: 'Dr. A', collected: 600, completedSessions: 1 }),
    entry({ therapistId: 'b', name: 'Dr. B', collected: 500, completedSessions: 4 }),
    entry({ therapistId: 'c', name: 'Dr. C', collected: 0, outstanding: 900 }),
    entry({ therapistId: 'd', name: 'Dr. D', collected: -40 }),
  ];

  const slices = buildTopDoctorsChartEntries(entries, 'revenue');

  assert.deepEqual(
    slices.map((slice) => ({ name: slice.name, value: slice.value })),
    [
      { name: 'Dr. A', value: 600 },
      { name: 'Dr. B', value: 500 },
    ]
  );
  assert.ok(Math.abs(slices[0].percentage - 600 / 11) < 0.0001);
  assert.ok(Math.abs(slices[1].percentage - 500 / 11) < 0.0001);
  assert.equal(slices[0].startAngle, 0);
  assert.equal(slices[1].endAngle, 360);
});

test('session slices use completed sessions, not revenue ranking', () => {
  const entries = [
    entry({ therapistId: 'a', name: 'Dr. A', collected: 900, completedSessions: 1 }),
    entry({ therapistId: 'b', name: 'Dr. B', collected: 100, completedSessions: 4 }),
  ];
  const colors = new Map([
    ['a', '#111111'],
    ['b', '#222222'],
  ]);

  const revenue = buildTopDoctorsChartEntries(entries, 'revenue', colors);
  const sessions = buildTopDoctorsChartEntries(entries, 'sessions', colors);

  assert.deepEqual(revenue.map((slice) => slice.name), ['Dr. A', 'Dr. B']);
  assert.deepEqual(sessions.map((slice) => slice.name), ['Dr. B', 'Dr. A']);
  assert.deepEqual(sessions.map((slice) => slice.value), [4, 1]);

  // A doctor keeps the same colour when the metric changes.
  const colorByTherapist = Object.fromEntries(
    [...revenue, ...sessions].map((slice) => [slice.name, slice.color])
  );
  assert.equal(colorByTherapist['Dr. A'], '#111111');
  assert.equal(colorByTherapist['Dr. B'], '#222222');
});

test('equal values produce equal percentages and a deterministic name tie-break', () => {
  const entries = [
    entry({ therapistId: 'z', name: 'Dr. Z', completedSessions: 2 }),
    entry({ therapistId: 'a', name: 'Dr. A', completedSessions: 2 }),
  ];

  const slices = buildTopDoctorsChartEntries(entries, 'sessions');

  assert.deepEqual(slices.map((slice) => slice.name), ['Dr. A', 'Dr. Z']);
  assert.ok(slices.every((slice) => Math.abs(slice.percentage - 50) < 0.0001));
  assert.equal(slices[0].endAngle - slices[0].startAngle, 180);
  assert.equal(slices[1].endAngle - slices[1].startAngle, 180);
});

test('a single positive value is drawn as a full circle', () => {
  const slices = buildTopDoctorsChartEntries(
    [entry({ collected: 250 })],
    'revenue'
  );

  assert.equal(slices.length, 1);
  assert.equal(slices[0].percentage, 100);
  assert.equal(slices[0].endAngle, 360);
  assert.equal((slices[0].path.match(/A 84 84/g) ?? []).length, 2);
});

test('empty and all-zero data produce no slices', () => {
  assert.deepEqual(buildTopDoctorsChartEntries([], 'revenue'), []);
  assert.deepEqual(
    buildTopDoctorsChartEntries(
      [entry({ collected: 0, completedSessions: 0, outstanding: 500 })],
      'revenue'
    ),
    []
  );
});
