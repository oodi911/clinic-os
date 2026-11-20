import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays,
  endOfMonth,
  formatCalendarRangeLabel,
  getCalendarDates,
  hourToMinutes,
  isIsoDate,
  isWithinClinicHours,
  shiftCalendarDate,
  startOfMonth,
  startOfWeek,
} from './calendar';
import { TODAY_DATE } from '../data/clinicSeed';

test('ISO date helpers are UTC-stable and reject invalid calendar days', () => {
  assert.equal(isIsoDate('2026-11-14'), true);
  assert.equal(isIsoDate('2026-02-30'), false);
  assert.equal(isIsoDate('14-11-2026'), false);
  assert.equal(addDays('2026-11-14', 1), '2026-11-15');
  assert.equal(addDays('2026-11-15', -1), '2026-11-14');
});

test('week navigation is anchored on the clinic Saturday week', () => {
  assert.equal(startOfWeek(TODAY_DATE), TODAY_DATE);
  const week = getCalendarDates('week', TODAY_DATE);
  assert.equal(week.length, 7);
  assert.equal(week[0], TODAY_DATE);
  assert.equal(week[6], addDays(TODAY_DATE, 6));
  assert.equal(shiftCalendarDate('week', TODAY_DATE, 1), addDays(TODAY_DATE, 7));
});

test('day and month navigation describe the visible range', () => {
  assert.deepEqual(getCalendarDates('day', TODAY_DATE), [TODAY_DATE]);
  assert.equal(shiftCalendarDate('day', TODAY_DATE, -1), '2026-11-13');

  assert.equal(startOfMonth(TODAY_DATE), '2026-11-01');
  assert.equal(endOfMonth(TODAY_DATE), '2026-11-30');
  const month = getCalendarDates('month', TODAY_DATE);
  assert.equal(month[0], '2026-11-01');
  assert.equal(month[month.length - 1], '2026-11-30');
  assert.equal(shiftCalendarDate('month', TODAY_DATE, 1), '2026-12-01');

  assert.equal(
    formatCalendarRangeLabel('day', TODAY_DATE, 'en').includes('2026'),
    true
  );
  assert.equal(
    formatCalendarRangeLabel('week', TODAY_DATE, 'en').includes('2026'),
    true
  );
});

test('clinic hour helpers use decimal hours consistently', () => {
  assert.equal(hourToMinutes(9.5), 570);
  assert.equal(isWithinClinicHours(8), true);
  assert.equal(isWithinClinicHours(17.5), true);
  assert.equal(isWithinClinicHours(18), false);
  assert.equal(isWithinClinicHours(7.5), false);
});
