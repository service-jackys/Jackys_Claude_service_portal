import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// job-card-tat.js is a browser script (UMD); evaluate it with a stand-in module.
const source = readFileSync(new URL('../../apps/web/src/job-card-tat.js', import.meta.url), 'utf8');
const mod: { exports: Record<string, any> } = { exports: {} };
new Function('module', source)(mod);
const tat = mod.exports as {
  compute(card: Record<string, unknown>, now: number | Date): any;
  format(hours: number): string;
  bandFor(hours: number): { key: string };
  isFinished(card: Record<string, unknown>): boolean;
};

const HOUR = 3600000;
const now = Date.parse('2026-12-04T05:00:00Z');
const running = (hoursAgo: number, extra: Record<string, unknown> = {}) => ({
  createdAt: new Date(now - hoursAgo * HOUR).toISOString(),
  status: 'Open',
  jobFinalStatus: 'WIP',
  finalStatus: null,
  ...extra,
});

test('TAT is shown as days and hours', () => {
  assert.equal(tat.format(0.4), '<1h');
  assert.equal(tat.format(7.9), '7h');
  assert.equal(tat.format(24), '1d 0h');
  assert.equal(tat.format(219.5), '9d 3h');
});

test('colour bands: green to 72 h, yellow to 5 days, amber to 7 days, red above', () => {
  assert.equal(tat.compute(running(72), now).band.key, 'green');
  assert.equal(tat.compute(running(72.5), now).band.key, 'yellow');
  assert.equal(tat.compute(running(120), now).band.key, 'yellow');
  assert.equal(tat.compute(running(121), now).band.key, 'amber');
  assert.equal(tat.compute(running(168), now).band.key, 'amber');
  assert.equal(tat.compute(running(169), now).band.key, 'red');
});

test('a running job counts up to now and moves on with the clock', () => {
  const card = running(30);
  assert.equal(tat.compute(card, now).text, '1d 6h');
  assert.equal(tat.compute(card, now + 2 * HOUR).text, '1d 8h');
  assert.equal(tat.compute(card, now).finished, false);
});

test('a finished job stops counting at its finish time', () => {
  const done = running(100, {
    status: 'Completed',
    finalizedAt: new Date(now - 30 * HOUR).toISOString(),
  });
  const result = tat.compute(done, now + 500 * HOUR);
  assert.equal(result.finished, true);
  assert.equal(result.text, '2d 22h');
  assert.equal(result.wholeHours, 70);
});

test('finished means Completed, Cancelled, Repair Completed, BER, Rejected or Delivered', () => {
  for (const jobFinalStatus of ['Repair Completed', 'BER', 'Rejected', 'Cancelled'])
    assert.equal(tat.isFinished(running(1, { jobFinalStatus })), true, jobFinalStatus);
  assert.equal(tat.isFinished(running(1, { status: 'Completed' })), true);
  assert.equal(tat.isFinished(running(1, { status: 'Cancelled' })), true);
  assert.equal(tat.isFinished(running(1, { finalStatus: 'Delivered' })), true);
  for (const jobFinalStatus of ['WIP', 'Spare pending', 'Customer approval pending'])
    assert.equal(tat.isFinished(running(1, { jobFinalStatus })), false, jobFinalStatus);
});

test('without finish timestamps the last update is the stop time; no start time gives no TAT', () => {
  const card = running(100, {
    jobFinalStatus: 'Repair Completed',
    updatedAt: new Date(now - 52 * HOUR).toISOString(),
  });
  assert.equal(tat.compute(card, now).wholeHours, 48);
  assert.equal(tat.compute({ status: 'Open' }, now), null);
});
