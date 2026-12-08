import test from 'node:test';
import assert from 'node:assert/strict';
import type { WeightMeasurement } from '../types/clinic';
import {
  buildWeightChartPoints,
  computePatientWeightSummary,
  formatWeightDelta,
  validateWeightInput,
} from './weightTracking';

function makeMeasurement(
  overrides: Partial<WeightMeasurement> & { id: string; weightKg: number; recordedDate: string }
): WeightMeasurement {
  return {
    patientId: 'pat-1',
    recordedAt: `${overrides.recordedDate}T09:00:00.000Z`,
    recordedByUserId: 'usr-ther-1',
    recordedByName: 'Dr. Therapist',
    isSuperseded: false,
    ...overrides,
  };
}

test('validateWeightInput accepts valid kg values and rejects out-of-range or invalid date inputs', () => {
  assert.deepEqual(validateWeightInput(74.256, '2026-11-14'), {
    valid: true,
    normalizedKg: 74.26,
  });
  assert.equal(validateWeightInput(0, '2026-11-14').valid, false);
  assert.equal(validateWeightInput(-5, '2026-11-14').valid, false);
  assert.equal(validateWeightInput(450, '2026-11-14').valid, false);
  assert.equal(validateWeightInput(Number.NaN, '2026-11-14').valid, false);
  assert.equal(validateWeightInput(72, '14-11-2026').valid, false);
  assert.equal(validateWeightInput(72, '').valid, false);
});

test('computePatientWeightSummary handles empty state, single entry, and factual signed deltas', () => {
  const empty = computePatientWeightSummary([], 'pat-1');
  assert.equal(empty.latest, null);
  assert.equal(empty.previous, null);
  assert.equal(empty.differenceKg, null);
  assert.equal(empty.hasChartData, false);

  const single = computePatientWeightSummary(
    [makeMeasurement({ id: 'w-1', weightKg: 82.4, recordedDate: '2026-10-01' })],
    'pat-1'
  );
  assert.equal(single.latest?.id, 'w-1');
  assert.equal(single.previous, null);
  assert.equal(single.differenceKg, null);
  assert.equal(single.hasChartData, false);

  const series = computePatientWeightSummary(
    [
      makeMeasurement({ id: 'w-3', weightKg: 79.8, recordedDate: '2026-11-14' }),
      makeMeasurement({ id: 'w-1', weightKg: 82.4, recordedDate: '2026-10-01' }),
      makeMeasurement({ id: 'w-2', weightKg: 81.0, recordedDate: '2026-10-20' }),
      makeMeasurement({ id: 'w-other', patientId: 'pat-2', weightKg: 60, recordedDate: '2026-11-14' }),
    ],
    'pat-1'
  );
  assert.equal(series.latest?.id, 'w-3');
  assert.equal(series.previous?.id, 'w-2');
  assert.equal(series.differenceKg, -1.2);
  assert.equal(series.hasChartData, true);
  assert.deepEqual(
    series.chronological.map((m) => m.id),
    ['w-1', 'w-2', 'w-3']
  );
  assert.deepEqual(
    series.activeHistory.map((m) => m.id),
    ['w-3', 'w-2', 'w-1']
  );
});

test('computePatientWeightSummary excludes superseded measurements from active trend while preserving audit history', () => {
  const summary = computePatientWeightSummary(
    [
      makeMeasurement({
        id: 'w-1',
        weightKg: 80,
        recordedDate: '2026-11-01',
      }),
      makeMeasurement({
        id: 'w-2-bad',
        weightKg: 88,
        recordedDate: '2026-11-10',
        isSuperseded: true,
      }),
      makeMeasurement({
        id: 'w-2-fixed',
        weightKg: 81.5,
        recordedDate: '2026-11-10',
        correctedFromId: 'w-2-bad',
        correctionReason: 'Scale zeroing typo',
      }),
    ],
    'pat-1'
  );

  assert.equal(summary.allEntries.length, 3);
  assert.equal(summary.activeHistory.length, 2);
  assert.equal(summary.latest?.id, 'w-2-fixed');
  assert.equal(summary.previous?.id, 'w-1');
  assert.equal(summary.differenceKg, 1.5);
  assert.equal(formatWeightDelta(summary.differenceKg), '+1.5 kg');
  assert.equal(formatWeightDelta(-0.4), '-0.4 kg');
  assert.equal(formatWeightDelta(0), '0.0 kg');
  assert.equal(formatWeightDelta(null), '—');
});

test('buildWeightChartPoints returns bounded SVG coordinates for 2+ points', () => {
  const chronological = [
    makeMeasurement({ id: 'w-1', weightKg: 80, recordedDate: '2026-10-01' }),
    makeMeasurement({ id: 'w-2', weightKg: 78.5, recordedDate: '2026-10-15' }),
    makeMeasurement({ id: 'w-3', weightKg: 77.2, recordedDate: '2026-11-01' }),
  ];
  const chart = buildWeightChartPoints(chronological, 460, 140, 36, 22);
  assert.equal(chart.points.length, 3);
  assert.ok(chart.minKg < 77.2);
  assert.ok(chart.maxKg > 80);
  assert.ok(chart.points[0].x < chart.points[1].x);
  assert.ok(chart.points[1].x < chart.points[2].x);
  // Lower weight sits lower visually (larger SVG y coordinate)
  assert.ok(chart.points[2].y > chart.points[0].y);
  assert.equal(chart.polyline.split(' ').length, 3);
});
