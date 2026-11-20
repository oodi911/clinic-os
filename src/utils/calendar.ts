/**
 * Pure calendar date/time helpers.
 *
 * All date arithmetic uses UTC calendar days so a clinic in any timezone sees
 * the same YYYY-MM-DD key. These helpers contain no business rules: they only
 * describe ranges, slots and geometry used by the interactive calendar view.
 */

export type CalendarView = 'day' | 'week' | 'month';

export const CLINIC_DAY_START_HOUR = 8;
export const CLINIC_DAY_END_HOUR = 18;
export const CALENDAR_SLOT_MINUTES = 30;
export const CALENDAR_HOUR_HEIGHT = 56;

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE_PATTERN.test(value)) return false;
  const parsed = parseIsoDate(value);
  return !Number.isNaN(parsed.getTime()) && toIsoDate(parsed) === value;
}

export function parseIsoDate(value: string): Date {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

export function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(isoDate: string, days: number): string {
  const date = parseIsoDate(isoDate);
  date.setUTCDate(date.getUTCDate() + days);
  return toIsoDate(date);
}

export function daysBetween(from: string, to: string): number {
  return Math.round(
    (parseIsoDate(to).getTime() - parseIsoDate(from).getTime()) /
      86_400_000
  );
}

/**
 * The seed week starts on Saturday, which is the clinic's documented
 * operating week. Week navigation is anchored on that same day so the
 * calendar and the existing reception board always agree.
 */
export function startOfWeek(isoDate: string): string {
  const weekday = parseIsoDate(isoDate).getUTCDay();
  const daysSinceSaturday = (weekday - 6 + 7) % 7;
  return addDays(isoDate, -daysSinceSaturday);
}

export function startOfMonth(isoDate: string): string {
  const date = parseIsoDate(isoDate);
  date.setUTCDate(1);
  return toIsoDate(date);
}

export function endOfMonth(isoDate: string): string {
  const date = parseIsoDate(isoDate);
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  return toIsoDate(date);
}

/** Inclusive list of calendar days shown for the requested view. */
export function getCalendarDates(
  view: CalendarView,
  anchorDate: string
): string[] {
  if (view === 'day') return [anchorDate];

  if (view === 'week') {
    const first = startOfWeek(anchorDate);
    return Array.from({ length: 7 }, (_, index) => addDays(first, index));
  }

  const first = startOfMonth(anchorDate);
  const last = endOfMonth(anchorDate);
  const dates: string[] = [];
  for (
    let cursor = first;
    cursor <= last;
    cursor = addDays(cursor, 1)
  ) {
    dates.push(cursor);
  }
  return dates;
}

/** Move the anchor by one whole view, preserving RTL-independent arithmetic. */
export function shiftCalendarDate(
  view: CalendarView,
  anchorDate: string,
  direction: -1 | 1
): string {
  if (view === 'day') return addDays(anchorDate, direction);
  if (view === 'week') return addDays(anchorDate, direction * 7);

  const date = parseIsoDate(anchorDate);
  date.setUTCMonth(date.getUTCMonth() + direction, 1);
  return toIsoDate(date);
}

/** Convert a decimal hour (9.5 = 09:30) into minutes from midnight. */
export function hourToMinutes(decimalHour: number): number {
  return Math.round(decimalHour * 60);
}

export function minutesToHour(minutes: number): number {
  return minutes / 60;
}

export function snapToSlot(
  minutes: number,
  slotMinutes: number = CALENDAR_SLOT_MINUTES
): number {
  return Math.round(minutes / slotMinutes) * slotMinutes;
}

export function isWithinClinicHours(decimalHour: number): boolean {
  return (
    Number.isFinite(decimalHour) &&
    decimalHour >= CLINIC_DAY_START_HOUR &&
    decimalHour < CLINIC_DAY_END_HOUR
  );
}

/** Pixel offset of a time within the vertical day grid. */
export function hourToOffset(
  decimalHour: number,
  hourHeight: number = CALENDAR_HOUR_HEIGHT,
  dayStartHour: number = CLINIC_DAY_START_HOUR
): number {
  return (decimalHour - dayStartHour) * hourHeight;
}

export function durationToHeight(
  durationMinutes: number,
  hourHeight: number = CALENDAR_HOUR_HEIGHT
): number {
  return (durationMinutes / 60) * hourHeight;
}

/** Human label for the currently displayed date range. */
export function formatCalendarRangeLabel(
  view: CalendarView,
  anchorDate: string,
  locale: 'en' | 'ar'
): string {
  const anchor = parseIsoDate(anchorDate);
  const formatter = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  if (view === 'day') return formatter.format(anchor);

  const dates = getCalendarDates(view, anchorDate);
  const first = dates[0];
  const last = dates[dates.length - 1];
  if (view === 'month') {
    return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(anchor);
  }
  return `${formatter.format(parseIsoDate(first))} – ${formatter.format(
    parseIsoDate(last)
  )}`;
}
