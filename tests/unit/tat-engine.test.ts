import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appointmentColour,
  computeTat,
  eventsFromHistory,
  expandHolidayRange,
  holdColour,
  jobColour,
  workingDaysBetween,
} from '../../packages/db/src/tat-engine.js';

test('the worked example: visit Mon 7 Dec, spare pending Thu 10, spare received Mon 14, done Wed 16', () => {
  const events = [
    { on: '2026-12-10', state: 'hold' as const },
    { on: '2026-12-14', state: 'run' as const },
    { on: '2026-12-16', state: 'stop' as const },
  ];
  const r = computeTat({ start: '2026-12-07', events, today: '2026-12-16' });
  assert.equal(r.workingDays, 5);
  assert.equal(r.holdDays, 3);
  assert.equal(r.state, 'stop');
});

test('Sunday never counts, even with no pause', () => {
  // Fri 11 Dec to Tue 15 Dec: Sat 12, Mon 14, Tue 15 (Sun 13 skipped).
  const r = computeTat({ start: '2026-12-11', events: [], today: '2026-12-15' });
  assert.equal(r.workingDays, 3);
  assert.equal(r.holdDays, 0);
  assert.equal(r.state, 'run');
});

test('public holidays are skipped as well', () => {
  const holidays = expandHolidayRange('2026-12-02', '2026-12-03');
  assert.deepEqual(holidays, ['2026-12-02', '2026-12-03']);
  // Mon 30 Nov to Fri 4 Dec: Tue 1, Fri 4 count (Wed 2, Thu 3 are holidays).
  assert.equal(workingDaysBetween('2026-11-30', '2026-12-04', { daysOff: [0], holidays }), 2);
});

test('a job still on hold reports how long it has been on hold', () => {
  const r = computeTat({
    start: '2026-12-07',
    events: [{ on: '2026-12-08', state: 'hold' }],
    today: '2026-12-16',
  });
  assert.equal(r.state, 'hold');
  assert.equal(r.holdSince, '2026-12-08');
  assert.equal(r.workingDays, 1);
  // Tue 9 to Wed 16 Dec without Sunday 13 = 7 working days on hold.
  assert.equal(r.holdDays, 7);
});

test('a walk-in job created and finished the same day is 0 days', () => {
  const r = computeTat({
    start: '2026-12-16',
    events: [{ on: '2026-12-16', state: 'stop' }],
    today: '2026-12-16',
  });
  assert.equal(r.workingDays, 0);
});

test('a stopped job stops counting even when read later', () => {
  const r = computeTat({
    start: '2026-12-07',
    events: [{ on: '2026-12-09', state: 'stop' }],
    today: '2026-12-31',
  });
  assert.equal(r.workingDays, 2);
});

test('a finished job moved back to a pending status stays paused', () => {
  const r = computeTat({
    start: '2026-12-07',
    events: [
      { on: '2026-12-09', state: 'stop' },
      { on: '2026-12-10', state: 'hold' },
    ],
    today: '2026-12-14',
  });
  assert.equal(r.workingDays, 2);
  assert.equal(r.state, 'hold');
  assert.equal(r.holdSince, '2026-12-10');
});

test('history rows: the typed date replaces the click date, Delivered is ignored', () => {
  const events = eventsFromHistory([
    { toStatus: 'Spare pending', changedOn: '2026-12-10' },
    { toStatus: 'Repair Completed', changedOn: '2026-12-16', typedOn: '2026-12-14' },
    { toStatus: 'Delivered', changedOn: '2026-12-17' },
  ]);
  assert.deepEqual(events, [
    { on: '2026-12-10', state: 'hold' },
    { on: '2026-12-14', state: 'stop' },
  ]);
});

test('colours follow the agreed limits', () => {
  assert.equal(appointmentColour(3), 'green');
  assert.equal(appointmentColour(4), 'red');
  assert.equal(jobColour(3), 'green');
  assert.equal(jobColour(4), 'amber');
  assert.equal(jobColour(5), 'amber');
  assert.equal(jobColour(6), 'red');
  assert.equal(holdColour(5), 'green');
  assert.equal(holdColour(6), 'red');
});
