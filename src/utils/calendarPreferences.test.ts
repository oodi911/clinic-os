import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from './calendar';
import { TODAY_DATE } from '../data/clinicSeed';
import {
  parseCalendarPreference,
  readCalendarPreference,
  writeCalendarPreference,
} from './calendarPreferences';

const NOW = new Date(2026, 10, 20, 12, 0, 0);

class MemoryStorage implements Storage {
  private values = new Map<string, string>();

  get length(): number {
    return this.values.size;
  }

  clear(): void {
    this.values.clear();
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  key(index: number): string | null {
    return Array.from(this.values.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

function stored(view: string, anchorDate: string, savedAt = NOW.getTime()): string {
  return JSON.stringify({ version: 1, view, anchorDate, savedAt });
}

test('calendar preference defaults safely for missing or malformed storage', () => {
  const expected = { view: 'week' as const, anchorDate: TODAY_DATE };
  assert.deepEqual(parseCalendarPreference(null, NOW), expected);
  assert.deepEqual(parseCalendarPreference('{', NOW), expected);
  assert.deepEqual(parseCalendarPreference('[]', NOW), expected);
  assert.deepEqual(parseCalendarPreference(stored('year', TODAY_DATE), NOW), expected);
  assert.deepEqual(parseCalendarPreference(stored('week', '2026-02-30'), NOW), expected);
  assert.deepEqual(parseCalendarPreference(stored('week', TODAY_DATE, Number.NaN), NOW), expected);
});

test('calendar preference accepts a recent valid day/week/month selection', () => {
  const anchorDate = addDays(TODAY_DATE, 9);
  assert.deepEqual(parseCalendarPreference(stored('day', anchorDate), NOW), {
    view: 'day',
    anchorDate,
  });
  assert.deepEqual(parseCalendarPreference(stored('month', TODAY_DATE), NOW), {
    view: 'month',
    anchorDate: TODAY_DATE,
  });
});

test('calendar preference rejects stale or unreasonably distant selections', () => {
  const expected = { view: 'week' as const, anchorDate: TODAY_DATE };
  const tooOld = new Date(NOW.getTime() - 31 * 86_400_000);
  const futureClock = new Date(NOW.getTime() + 2 * 86_400_000);

  assert.deepEqual(parseCalendarPreference(stored('week', TODAY_DATE, tooOld.getTime()), NOW), expected);
  assert.deepEqual(parseCalendarPreference(stored('week', TODAY_DATE, futureClock.getTime()), NOW), expected);
  assert.deepEqual(
    parseCalendarPreference(stored('week', addDays(TODAY_DATE, 366)), NOW),
    expected
  );
});

test('calendar preference round-trips through safe UI storage only', () => {
  const storage = new MemoryStorage();
  const preference = { view: 'month' as const, anchorDate: addDays(TODAY_DATE, 14) };

  writeCalendarPreference(preference, storage, NOW);
  assert.deepEqual(readCalendarPreference(storage, NOW), preference);

  const raw = storage.getItem('clinic-os-calendar-preference-v1');
  assert.ok(raw);
  assert.equal(JSON.parse(raw).version, 1);
  assert.equal(JSON.parse(raw).savedAt, NOW.getTime());
  assert.equal(JSON.stringify(preference.anchorDate).includes('appointment'), false);
});
