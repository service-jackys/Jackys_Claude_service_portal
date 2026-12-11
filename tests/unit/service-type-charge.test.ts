import assert from 'node:assert/strict';
import test from 'node:test';
import {
  fallbackServiceType,
  serviceChargeRate,
  type RateCardSection,
} from '../../apps/api/src/job-cards/service-type.js';

// The live Rate card (all rates incl. VAT): warranty list and the Non-Warranty (Customer Paying) list.
const card: RateCardSection[] = [
  {
    key: 'warranty_repairs',
    label: 'Warranty Repairs',
    activities: [
      { name: 'SDA', rate: 50 },
      { name: 'MDA – Standard', rate: 100 },
      { name: 'MDA – Gas Charging', rate: 200 },
      { name: 'External Repair', rate: 60 },
    ],
  },
  {
    key: 'non_warranty_repairs',
    label: 'Non-Warranty Repairs (Customer Paying)',
    activities: [
      { name: 'SDA', rate: 60 },
      { name: 'MDA Standard', rate: 125 },
      { name: 'MDA Built-in', rate: 150 },
      { name: 'OOW inspection', rate: 60 },
    ],
  },
];

test('SDA bills 50 in warranty and 60 out of warranty', () => {
  assert.equal(serviceChargeRate(card, 'SDA', 'In Warranty'), 50);
  assert.equal(serviceChargeRate(card, 'SDA', 'Out Warranty'), 60);
});

test('MDA Standard bills 100 in warranty and 125 out of warranty (JBC-2026-00126)', () => {
  assert.equal(serviceChargeRate(card, 'MDA Standard', 'In Warranty'), 100);
  assert.equal(serviceChargeRate(card, 'MDA Standard', 'Out Warranty'), 125);
});

test('MDA Built-in: 150 out of warranty, the standard MDA line in warranty', () => {
  assert.equal(serviceChargeRate(card, 'MDA Built-in', 'Out Warranty'), 150);
  assert.equal(serviceChargeRate(card, 'MDA Built-in', 'In Warranty'), 100);
});

test('Gas charging has no out-of-warranty line, AC has none: no guess', () => {
  assert.equal(serviceChargeRate(card, 'MDA Gas charging', 'In Warranty'), 200);
  assert.equal(serviceChargeRate(card, 'MDA Gas charging', 'Out Warranty'), null);
  assert.equal(serviceChargeRate(card, 'AC', 'In Warranty'), null);
  assert.equal(serviceChargeRate(card, 'AC', 'Out Warranty'), null);
});

test('an unknown warranty or type gives no automatic charge', () => {
  assert.equal(serviceChargeRate(card, 'SDA', null), null);
  assert.equal(serviceChargeRate(card, null, 'In Warranty'), null);
  assert.equal(serviceChargeRate(null, 'SDA', 'In Warranty'), null);
});

test('with no Non-Warranty MDA line the old warranty-list MDA charge is kept (never 0)', () => {
  const old: RateCardSection[] = [card[0]];
  assert.equal(serviceChargeRate(old, 'MDA Standard', 'Out Warranty'), 100);
  assert.equal(serviceChargeRate(old, 'SDA', 'Out Warranty'), null);
});

test('the stock main group gives the default type', () => {
  assert.equal(fallbackServiceType('MDA'), 'MDA Standard');
  assert.equal(fallbackServiceType(' sda '), 'SDA');
  assert.equal(fallbackServiceType('AC'), null);
  assert.equal(fallbackServiceType(null), null);
});
