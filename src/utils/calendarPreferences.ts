import { TODAY_DATE } from '../data/clinicSeed';
import { daysBetween, isIsoDate, type CalendarView } from './calendar';

/**
 * UI-only calendar preferences.
 *
 * These values only control which period the calendar opens on. They never
 * contain appointment data and are never applied to records or sync operations.
 * The clinic database and encrypted stores remain authoritative.
 */

const STORAGE_KEY = 'clinic-os-calendar-preference-v1';
const MAX_PREFERENCE_AGE_DAYS = 30;
const MAX_ANCHOR_DISTANCE_DAYS = 365;
const CALENDAR_VIEWS: CalendarView[] = ['day', 'week', 'month'];

export interface CalendarPreference {
  view: CalendarView;
  anchorDate: string;
}

interface StoredCalendarPreference extends CalendarPreference {
  version: 1;
  savedAt: number;
}

const DEFAULT_PREFERENCE: CalendarPreference = {
  view: 'week',
  anchorDate: TODAY_DATE,
};

function defaultStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function parseCalendarPreference(
  raw: string | null,
  now: Date = new Date()
): CalendarPreference {
  if (!raw) return { ...DEFAULT_PREFERENCE };

  let parsed: Partial<StoredCalendarPreference>;
  try {
    parsed = JSON.parse(raw) as Partial<StoredCalendarPreference>;
  } catch {
    return { ...DEFAULT_PREFERENCE };
  }

  if (parsed.version !== 1) return { ...DEFAULT_PREFERENCE };
  if (!parsed.view || !CALENDAR_VIEWS.includes(parsed.view)) {
    return { ...DEFAULT_PREFERENCE };
  }
  if (
    typeof parsed.anchorDate !== 'string' ||
    !isIsoDate(parsed.anchorDate) ||
    typeof parsed.savedAt !== 'number' ||
    !Number.isFinite(parsed.savedAt)
  ) {
    return { ...DEFAULT_PREFERENCE };
  }

  const ageDays = (now.getTime() - parsed.savedAt) / 86_400_000;
  if (ageDays < -1 || ageDays > MAX_PREFERENCE_AGE_DAYS) {
    return { ...DEFAULT_PREFERENCE };
  }

  const distanceFromClinicToday = Math.abs(
    daysBetween(TODAY_DATE, parsed.anchorDate)
  );
  if (distanceFromClinicToday > MAX_ANCHOR_DISTANCE_DAYS) {
    return { ...DEFAULT_PREFERENCE };
  }

  return { view: parsed.view, anchorDate: parsed.anchorDate };
}

export function readCalendarPreference(
  storage: Storage | null = defaultStorage(),
  now: Date = new Date()
): CalendarPreference {
  if (!storage) return { ...DEFAULT_PREFERENCE };
  try {
    return parseCalendarPreference(storage.getItem(STORAGE_KEY), now);
  } catch {
    return { ...DEFAULT_PREFERENCE };
  }
}

export function writeCalendarPreference(
  preference: CalendarPreference,
  storage: Storage | null = defaultStorage(),
  now: Date = new Date()
): void {
  if (!storage) return;
  const stored: StoredCalendarPreference = {
    version: 1,
    view: CALENDAR_VIEWS.includes(preference.view) ? preference.view : DEFAULT_PREFERENCE.view,
    anchorDate: isIsoDate(preference.anchorDate)
      ? preference.anchorDate
      : DEFAULT_PREFERENCE.anchorDate,
    savedAt: now.getTime(),
  };
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Preferences are best-effort; storage failures must not break the calendar.
  }
}
