import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyPortalTiers,
  DEFAULT_PRICING_RULES,
  priceInstallLine,
  type PricingRules,
} from '../../apps/api/src/revenue-dashboard/pricing-logic.js';

// The workbook's discount table ends at 41-50 units at 25%; the portal's Pricing Masters go to 91-100 at 35%.
const workbook: PricingRules = {
  ...DEFAULT_PRICING_RULES,
  deliveryInstall: {
    ...DEFAULT_PRICING_RULES.deliveryInstall,
    discounts: [
      { minimum: 1, maximum: 1, tier: '1 unit', discount: 0 },
      { minimum: 2, maximum: 5, tier: '2-5 units', discount: 0.05 },
      { minimum: 41, maximum: 50, tier: '41-50 units', discount: 0.25 },
    ],
  },
  install: {
    ...DEFAULT_PRICING_RULES.install,
    discounts: [
      { minimum: 1, maximum: 1, tier: '1 unit', discount: 0 },
      { minimum: 41, maximum: 50, tier: '41-50 units', discount: 0.25 },
    ],
  },
};
const tiers = [
  { min: 1, max: 1, label: '1 unit', rate: 0 },
  { min: 41, max: 50, label: '41-50 units', rate: 0.25 },
  { min: 51, max: 60, label: '51-60 units', rate: 0.27 },
  { min: 61, max: 70, label: '61-70 units', rate: 0.29 },
];
const modes = { dandi: { discounts: tiers }, install: { discounts: tiers } };
const price = (rules: PricingRules, qty: number) =>
  priceInstallLine(rules, 'CSIII', {
    qty,
    category: 'Freestanding Washing Machine',
    trips: 1,
    crewSize: 2,
  });

test('tiers above the workbook last row come from the portal; the workbook tiers stay as they are', () => {
  const merged = applyPortalTiers(workbook, modes);
  assert.deepEqual(
    merged.deliveryInstall.discounts.map((d) => [d.minimum, d.discount]),
    [
      [1, 0],
      [2, 0.05],
      [41, 0.25],
      [51, 0.27],
      [61, 0.29],
    ],
  );
  // Up to 50 units nothing changes, even where the portal table says something else.
  assert.equal(price(merged, 45).discountRate, price(workbook, 45).discountRate);
  assert.equal(price(workbook, 55).discountRate, 0.25);
  assert.equal(price(merged, 55).discountRate, 0.27);
  assert.equal(price(merged, 65).discountRate, 0.29);
});

test('without portal tiers, or when the workbook already reaches further, nothing is added', () => {
  assert.equal(applyPortalTiers(workbook, undefined), workbook);
  const long = {
    ...workbook,
    deliveryInstall: {
      ...workbook.deliveryInstall,
      discounts: [{ minimum: 41, maximum: 999999, tier: '41+ units', discount: 0.22 }],
    },
  };
  assert.deepEqual(
    applyPortalTiers(long, modes).deliveryInstall.discounts,
    long.deliveryInstall.discounts,
  );
});
