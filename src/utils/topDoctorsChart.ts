import type { DoctorPerformanceEntry } from './dashboardRanges';

/**
 * Presentation-only aggregation for the Owner Top Doctors pie chart.
 * It ranks values already calculated by `buildDoctorPerformanceSummary`;
 * no revenue, session count, attribution or currency rule is re-implemented.
 */

export type TopDoctorsMetric = 'revenue' | 'sessions';

export interface TopDoctorsChartEntry {
  id: string;
  name: string;
  value: number;
  color: string;
  percentage: number;
  startAngle: number;
  endAngle: number;
  path: string;
}

/* Controlled clinical palette. Legend colours are assigned from the therapist
   roster, so a doctor keeps the same colour when the metric changes. */
export const TOP_DOCTORS_COLORS = [
  '#168C83',
  '#75C5B4',
  '#183B3A',
  '#4F8C77',
  '#0F6F68',
  '#9BD3C3',
  '#3B5F59',
  '#C7A96A',
  '#5B7A9B',
  '#A46D8A',
] as const;

const PIE_RADIUS = 84;
const PIE_CENTER = 100;

function pointOnCircle(angleDegrees: number): { x: number; y: number } {
  const radians = ((angleDegrees - 90) * Math.PI) / 180;
  return {
    x: PIE_CENTER + PIE_RADIUS * Math.cos(radians),
    y: PIE_CENTER + PIE_RADIUS * Math.sin(radians),
  };
}

/** SVG arc for one slice; a lone 100% entry is drawn as a full circle. */
function pieSlicePath(startAngle: number, endAngle: number): string {
  if (endAngle - startAngle >= 359.999) {
    const left = PIE_CENTER - PIE_RADIUS;
    const right = PIE_CENTER + PIE_RADIUS;
    return (
      `M ${left} ${PIE_CENTER} ` +
      `A ${PIE_RADIUS} ${PIE_RADIUS} 0 1 0 ${right} ${PIE_CENTER} ` +
      `A ${PIE_RADIUS} ${PIE_RADIUS} 0 1 0 ${left} ${PIE_CENTER} Z`
    );
  }

  const start = pointOnCircle(startAngle);
  const end = pointOnCircle(endAngle);
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;
  return (
    `M ${PIE_CENTER} ${PIE_CENTER} ` +
    `L ${start.x.toFixed(3)} ${start.y.toFixed(3)} ` +
    `A ${PIE_RADIUS} ${PIE_RADIUS} 0 ${largeArc} 1 ${end.x.toFixed(3)} ${end.y.toFixed(3)} Z`
  );
}

/** Ranks recorded values and converts them into stable pie slices. */
export function buildTopDoctorsChartEntries(
  entries: DoctorPerformanceEntry[],
  metric: TopDoctorsMetric,
  colorByTherapist: Map<string, string> = new Map()
): TopDoctorsChartEntry[] {
  const ranked = entries
    .map((entry, index) => ({
      id: entry.therapistId,
      name: entry.name,
      value:
        metric === 'revenue'
          ? Math.max(0, entry.collected)
          : Math.max(0, entry.completedSessions),
      color:
        colorByTherapist.get(entry.therapistId) ??
        TOP_DOCTORS_COLORS[index % TOP_DOCTORS_COLORS.length],
    }))
    .filter((entry) => entry.value > 0)
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));

  const total = ranked.reduce((sum, entry) => sum + entry.value, 0);
  if (total <= 0) return [];

  let cursor = 0;
  return ranked.map((entry, index) => {
    const endAngle =
      index === ranked.length - 1 ? 360 : cursor + (entry.value / total) * 360;
    const startAngle = cursor;
    cursor = endAngle;
    return {
      ...entry,
      percentage: (entry.value / total) * 100,
      startAngle,
      endAngle,
      path: pieSlicePath(startAngle, endAngle),
    };
  });
}
