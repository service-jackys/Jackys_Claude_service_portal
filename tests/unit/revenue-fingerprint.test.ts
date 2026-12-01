import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildFingerprint,
  changedParts,
  describeChange,
  stableText,
} from '../../apps/api/src/revenue-dashboard/fingerprint.js';

const base = {
  release: 338,
  masters: { modes: { dandi: { discounts: [{ min: 1, max: 1, rate: 0 }] } }, flatRates: { a: 1 } },
  fridge: { enabled: true, smallBase: 30, repriceOlder: false },
  rates: null,
  transport: { dailyCap: true, maxTrips: 2 },
  salesmen: [['sanu', 'SANU']],
};

test('key order does not change the fingerprint', () => {
  assert.equal(stableText({ a: 1, b: { c: 2, d: 3 } }), stableText({ b: { d: 3, c: 2 }, a: 1 }));
  const reordered = { ...base, fridge: { repriceOlder: false, smallBase: 30, enabled: true } };
  assert.equal(buildFingerprint(reordered).hash, buildFingerprint(base).hash);
});

test('nothing changed means nothing to recalculate', () => {
  const saved = buildFingerprint(base);
  assert.deepEqual(changedParts(saved, buildFingerprint(base)), []);
});

test('a new release is noticed on its own', () => {
  const changed = changedParts(buildFingerprint(base), buildFingerprint({ ...base, release: 339 }));
  assert.deepEqual(changed, ['release']);
  assert.equal(describeChange(changed), 'a new portal release');
});

test('a Pricing Masters tier edit is noticed', () => {
  const edited = {
    ...base,
    masters: { ...base.masters, modes: { dandi: { discounts: [{ min: 1, max: 1, rate: 0.05 }] } } },
  };
  assert.deepEqual(changedParts(buildFingerprint(base), buildFingerprint(edited)), ['masters']);
});

test('fridge settings, locked rates and transport rules are each noticed', () => {
  const now = buildFingerprint({
    ...base,
    fridge: { ...base.fridge, repriceOlder: true },
    rates: { jobRates: { CSIJW: 50 } },
    transport: { dailyCap: false, maxTrips: 2 },
  });
  assert.deepEqual(changedParts(buildFingerprint(base), now), ['fridge', 'rates', 'transport']);
});

test('a batch never recalculated since this feature counts as everything changed', () => {
  const all = changedParts(undefined, buildFingerprint(base));
  assert.equal(all.length, 6);
  assert.deepEqual(changedParts(null, buildFingerprint(base)), all);
});

test('a Salesmen list or spelling change is noticed', () => {
  const edited = { ...base, salesmen: [...base.salesmen, ['sanu 0502011675', 'SANU']] };
  const changed = changedParts(buildFingerprint(base), buildFingerprint(edited));
  assert.deepEqual(changed, ['salesmen']);
});
