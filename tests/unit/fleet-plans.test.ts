import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultPlan, maintenanceRows, mergePlan } from '../../apps/api/src/fleet/rules.js';

test('a petrol vehicle has spark plugs where a diesel has its fuel filter', () => {
  const keys = (fuel: 'diesel' | 'petrol') =>
    maintenanceRows([], null, '2026-12-24', defaultPlan(fuel)).map((r) => r.key);
  assert.ok(keys('diesel').includes('fuel_filter') && !keys('diesel').includes('spark_plugs'));
  assert.ok(keys('petrol').includes('spark_plugs') && !keys('petrol').includes('fuel_filter'));
});

test("one vehicle's change wins over the saved plan, which wins over the starting value", () => {
  const item = (km: number) => ({ use: true, km, months: null });
  const plan = mergePlan(
    'petrol',
    { engine_oil: item(9000), spark_plugs: item(60000) },
    { engine_oil: item(8000) },
  );
  assert.equal(plan.engine_oil.km, 8000);
  assert.equal(plan.spark_plugs.km, 60000);
  assert.equal(plan.filters.km, 10000);
  const rows = maintenanceRows(
    [{ servicedOn: '2026-12-01', km: 50000, items: ['engine_oil'] }],
    50100,
    '2026-12-24',
    plan,
  );
  assert.equal(rows[0].interval, '8,000 km');
  assert.equal(rows[0].nextKm, 58000);
});

test('an item switched off is left out, and one tyre item can stand alone', () => {
  const plan = defaultPlan('diesel');
  plan.battery = { use: false, km: null, months: 12 };
  plan.tyre_rotation = { use: false, km: 10000, months: null };
  const rows = maintenanceRows([], null, '2026-12-24', plan);
  assert.ok(!rows.some((r) => r.key === 'battery'));
  assert.equal(rows.find((r) => r.key === 'tyres')?.interval, '1.6 mm or 5 years');
});
