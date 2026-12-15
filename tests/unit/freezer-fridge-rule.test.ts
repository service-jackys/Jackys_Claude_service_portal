import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_PRICING_RULES } from '../../apps/api/src/revenue-dashboard/pricing-logic.js';
import { DEFAULT_FRIDGE_SCENARIO } from '../../apps/api/src/revenue-dashboard/fridge-scenario.js';
import { ratesOf } from '../../apps/api/src/revenue-dashboard/rate-overrides.js';
import { fridgeRevenue } from '../../apps/api/src/revenue-dashboard/scenario-run.js';
import { effectivePricingCategory } from '../../packages/db/src/category-mappings.js';

// Modification #395: freezers follow the fridge capacity rule once management applies it.

test('a fridge group always gets the fridge category, a freezer only after Apply', () => {
  assert.equal(effectivePricingCategory('FRIDGE', 'Default', true), 'Freestanding Refrigerator');
  assert.equal(effectivePricingCategory('FREEZER', 'Default', true), 'Default');
  assert.equal(
    effectivePricingCategory('freezer ', 'Default', true, true),
    'Freestanding Refrigerator',
  );
  // a group the mapping marks delivery-only keeps no category
  assert.equal(effectivePricingCategory('FREEZER', null, false, true), null);
  assert.equal(
    effectivePricingCategory('COOKER', 'Freestanding Cooker', true, true),
    'Freestanding Cooker',
  );
});

const freezerLine = (id: string, invoice: string, qty: number) => ({
  id,
  jobType: 'CSIII',
  invDelNo: invoice,
  qty,
  unitPrice: 60,
  workbookRevenue: qty * 60,
  remarks: null,
  billingCode: null,
  originalJobValue: 0,
  year: 2026,
  monthNo: 11,
  salesPerson: 'SHIVA',
  pricing: {
    applianceCategory: 'Default',
    erpModels: 'VCF550',
    crewSize: 2,
    netUnitRate: 60,
    before: {},
  },
});
const inputs = {
  lines: [freezerLine('1', 'A', 2)],
  transportLines: [],
  sheetRows: [],
  transportRules: {
    dailyCap: false,
    deliveryOnlyCap: false,
    mixedInvoiceTransport: false,
    maxTrips: 2,
  },
};
const lookup = new Map([['VCF550', { litres: 550, source: 'description', group: 'FREEZER' }]]);
const rates = ratesOf(DEFAULT_PRICING_RULES);

test('freezer revenue stays as booked until the fridge rule is applied to freezers', () => {
  const off = fridgeRevenue(
    inputs as never,
    DEFAULT_PRICING_RULES,
    rates,
    DEFAULT_FRIDGE_SCENARIO,
    lookup,
  );
  assert.equal(off.fridge.size, 0);
  assert.equal(off.revenue.get('1'), 120);
});

test('once applied, a freezer is priced by capacity like a fridge', () => {
  const on = fridgeRevenue(
    inputs as never,
    DEFAULT_PRICING_RULES,
    rates,
    { ...DEFAULT_FRIDGE_SCENARIO, freezersFollowFridge: true },
    lookup,
  );
  const f = on.fridge.get('1');
  assert.ok(f, 'the freezer line is priced by the fridge rule');
  assert.equal(f.litres, 550);
  assert.equal(f.large, true);
});
