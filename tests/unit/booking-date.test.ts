import assert from 'node:assert/strict';
import test from 'node:test';
import {
  dubaiToday,
  isPastBookingDate,
  mayBackdate,
} from '../../apps/api/src/appointments/booking-date.js';

test('today is the Dubai date, also just after midnight there', () => {
  assert.equal(dubaiToday(new Date('2026-12-28T20:30:00Z')), '2026-12-29');
});

test('yesterday is past; today and later are not', () => {
  const now = new Date('2026-12-29T08:00:00Z');
  assert.equal(isPastBookingDate('2026-12-28', now), true);
  assert.equal(isPastBookingDate('2026-12-29', now), false);
  assert.equal(isPastBookingDate('2027-01-01', now), false);
});

test('only an administrator or the back-date permission may use a past date', () => {
  assert.equal(mayBackdate(['*']), true);
  assert.equal(mayBackdate(['appointments.backdate']), true);
  assert.equal(mayBackdate(['appointments.write', 'scheduler.write']), false);
});
