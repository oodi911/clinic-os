import type { WeightMeasurement } from '../types/clinic';

export interface WeightSummary {
  /** Active (non-superseded) measurements sorted newest first. */
  activeHistory: WeightMeasurement[];
  /** Active measurements sorted oldest first for trend plotting. */
  chronological: WeightMeasurement[];
  /** All measurements including superseded entries for audit visibility. */
  allEntries: WeightMeasurement[];
  latest: WeightMeasurement | null;
  previous: WeightMeasurement | null;
  /** Factual signed difference (latest.weightKg - previous.weightKg), rounded to 2 decimals. */
  differenceKg: number | null;
  hasChartData: boolean;
}

export interface WeightValidationResult {
  valid: boolean;
  error?: string;
  normalizedKg?: number;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function roundWeightKg(value: number): number {
  return Math.round(value * 100) / 100;
}

export function validateWeightInput(
  weightKg: number,
  recordedDate: string
): WeightValidationResult {
  if (typeof weightKg !== 'number' || !Number.isFinite(weightKg)) {
    return { valid: false, error: 'Weight must be a valid number in kg.' };
  }
  if (weightKg <= 0 || weightKg > 400) {
    return { valid: false, error: 'Weight must be greater than 0 and at most 400 kg.' };
  }
  if (typeof recordedDate !== 'string' || !ISO_DATE_RE.test(recordedDate.trim())) {
    return { valid: false, error: 'Measurement date must be in YYYY-MM-DD format.' };
  }
  return {
    valid: true,
    normalizedKg: roundWeightKg(weightKg),
  };
}

export function compareWeightMeasurementsAsc(
  a: WeightMeasurement,
  b: WeightMeasurement
): number {
  const dateCmp = a.recordedDate.localeCompare(b.recordedDate);
  if (dateCmp !== 0) return dateCmp;
  const tsCmp = a.recordedAt.localeCompare(b.recordedAt);
  if (tsCmp !== 0) return tsCmp;
  return a.id.localeCompare(b.id);
}

/**
 * Computes factual weight summary metrics for a single patient.
 * Never overwrites history; superseded entries remain available in allEntries
 * while activeHistory/chronological reflect the current effective series.
 */
export function computePatientWeightSummary(
  measurements: WeightMeasurement[],
  patientId?: string
): WeightSummary {
  const scoped = patientId
    ? measurements.filter((m) => m.patientId === patientId)
    : [...measurements];

  const allEntries = [...scoped].sort((a, b) => compareWeightMeasurementsAsc(b, a));
  const chronological = scoped
    .filter((m) => !m.isSuperseded)
    .sort(compareWeightMeasurementsAsc);
  const activeHistory = [...chronological].reverse();

  const latest = activeHistory[0] ?? null;
  const previous = activeHistory[1] ?? null;
  const differenceKg =
    latest && previous ? roundWeightKg(latest.weightKg - previous.weightKg) : null;

  return {
    activeHistory,
    chronological,
    allEntries,
    latest,
    previous,
    differenceKg,
    hasChartData: chronological.length >= 2,
  };
}

export interface WeightChartPoint {
  id: string;
  date: string;
  weightKg: number;
  x: number;
  y: number;
}

export function buildWeightChartPoints(
  chronological: WeightMeasurement[],
  width = 460,
  height = 140,
  padX = 36,
  padY = 22
): {
  points: WeightChartPoint[];
  minKg: number;
  maxKg: number;
  polyline: string;
} {
  if (chronological.length === 0) {
    return { points: [], minKg: 0, maxKg: 0, polyline: '' };
  }
  const weights = chronological.map((m) => m.weightKg);
  const rawMin = Math.min(...weights);
  const rawMax = Math.max(...weights);
  const span = rawMax - rawMin;
  const margin = span < 1 ? 1 : span * 0.15;
  const minKg = Math.max(0, roundWeightKg(rawMin - margin));
  const maxKg = roundWeightKg(rawMax + margin);
  const effectiveRange = Math.max(maxKg - minKg, 0.5);

  const usableW = Math.max(10, width - padX * 2);
  const usableH = Math.max(10, height - padY * 2);

  const points: WeightChartPoint[] = chronological.map((m, idx) => {
    const x =
      chronological.length === 1
        ? width / 2
        : padX + (idx / (chronological.length - 1)) * usableW;
    const norm = (m.weightKg - minKg) / effectiveRange;
    const y = height - padY - norm * usableH;
    return {
      id: m.id,
      date: m.recordedDate,
      weightKg: m.weightKg,
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
    };
  });

  return {
    points,
    minKg,
    maxKg,
    polyline: points.map((p) => `${p.x},${p.y}`).join(' '),
  };
}

export function formatWeightDelta(deltaKg: number | null): string {
  if (deltaKg === null) return '—';
  const rounded = roundWeightKg(deltaKg);
  if (rounded === 0) return '0.0 kg';
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)} kg`;
}
