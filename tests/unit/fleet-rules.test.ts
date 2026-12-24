import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addMonths,
  expiryStatus,
  maintenanceRows,
  nextAcDue,
  vehicleStatus,
} from '../../apps/api/src/fleet/rules.js';

const today = '2026-12-24';
const service = (servicedOn: string, km: number | null, ...items: string[]) => ({
  servicedOn,
  km,
  items,
});
const row = (rows: ReturnType<typeof maintenanceRows>, key: string) =>
  rows.find((r) => r.key === key)!;

test('nothing entered shows as not entered, never as OK', () => {
  const rows = maintenanceRows([], null, today);
  assert.equal(rows.length, 7);
  assert.ok(rows.every((r) => r.status.label === 'Not entered'));
  assert.equal(vehicleStatus(rows, [expiryStatus(null, today)]).label, 'Details missing');
});

test('engine oil is due by km or by date, whichever comes first', () => {
  const at = (km: number | null, on = '2026-10-01') =>
    row(maintenanceRows([service(on, 50000, 'engine_oil')], km, today), 'engine_oil').status;
  assert.deepEqual(at(59000), { level: 'green', label: 'OK' });
  assert.deepEqual(at(59500), { level: 'amber', label: 'Due in 500 km' });
  assert.deepEqual(at(60001), { level: 'red', label: 'Overdue 1 km' });
  assert.deepEqual(at(51000, '2026-07-01'), { level: 'amber', label: 'Due in 8 days' });
  assert.deepEqual(at(51000, '2026-06-23'), { level: 'red', label: 'Overdue 1 day' });
});

test('dates, AC every April, brakes and expiries', () => {
  assert.equal(addMonths('2026-08-31', 6), '2027-02-28');
  assert.equal(nextAcDue('2026-04-15'), '2027-04-30');
  assert.equal(nextAcDue('2026-01-10'), '2026-04-30');
  const older = maintenanceRows(
    [service('2026-11-01', 100, 'engine_oil'), service('2026-05-01', 50, 'brakes')],
    100,
    today,
  );
  assert.equal(row(older, 'brakes').status.label, 'Check at next service');
  assert.equal(expiryStatus('2026-12-23', today).label, 'Expired');
  assert.equal(expiryStatus('2027-02-22', today).label, 'Renewal in 60 days');
  assert.equal(expiryStatus('2027-02-23', today).label, 'OK');
  assert.equal(vehicleStatus(older, [expiryStatus('2026-12-01', today)]).label, 'Document expired');
});

test('tyres are one row showing the more urgent of rotation and replacement', () => {
  const tyres = (rows: ReturnType<typeof maintenanceRows>) => row(rows, 'tyres');
  const rotated = maintenanceRows([service('2026-10-01', 50000, 'tyre_rotation')], 60450, today);
  assert.equal(tyres(rotated).status.label, 'Rotation overdue 450 km');
  assert.equal(tyres(rotated).lastWhat, 'Rotated');
  const old = maintenanceRows([service('2021-12-01', 50000, 'tyre_replacement')], 51000, today);
  assert.equal(tyres(old).status.label, 'Replacement overdue 23 days');
  assert.equal(tyres(old).lastWhat, 'Replaced');
});
