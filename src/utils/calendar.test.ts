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
  const weekStart = startOfWeek(TODAY_DATE);
  assert.equal(new Date(`${weekStart}T00:00:00.000Z`).getUTCDay(), 6);
  const week = getCalendarDates('week', TODAY_DATE);
  assert.equal(week.length, 7);
  assert.equal(week[0], weekStart);
  assert.equal(week[6], addDays(weekStart, 6));
  assert.equal(shiftCalendarDate('week', TODAY_DATE, 1), addDays(TODAY_DATE, 7));
});

test('day and month navigation describe the visible range', () => {
  assert.deepEqual(getCalendarDates('day', TODAY_DATE), [TODAY_DATE]);
  assert.equal(shiftCalendarDate('day', TODAY_DATE, -1), addDays(TODAY_DATE, -1));

  const monthStart = startOfMonth(TODAY_DATE);
  const monthEnd = endOfMonth(TODAY_DATE);
  assert.equal(monthStart.slice(-2), '01');
  const month = getCalendarDates('month', TODAY_DATE);
  assert.equal(month[0], monthStart);
  assert.equal(month[month.length - 1], monthEnd);
  assert.equal(shiftCalendarDate('month', TODAY_DATE, 1), addDays(monthEnd, 1));

  assert.equal(
    formatCalendarRangeLabel('day', TODAY_DATE, 'en').includes(TODAY_DATE.slice(0, 4)),
    true
  );
  assert.equal(
    formatCalendarRangeLabel('week', TODAY_DATE, 'en').includes(TODAY_DATE.slice(0, 4)),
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
