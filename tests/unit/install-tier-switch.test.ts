import assert from 'node:assert/strict';
import test from 'node:test';
import {
  priceDeliveryNote,
  type EngineMaster,
} from '../../apps/api/src/dandi-jobs/pricing-engine.js';
import {
  DEFAULT_PRICING_RULES,
  portalInstallTiers,
} from '../../apps/api/src/revenue-dashboard/pricing-logic.js';
import {
  computeRevenue,
  overlayRates,
  ratesOf,
} from '../../apps/api/src/revenue-dashboard/rate-overrides.js';
import type { RateLine } from '../../packages/db/src/revenue-rate-overrides.js';
import type { TransportRules } from '../../apps/api/src/revenue-dashboard/transport-rules.js';

// The one installation-only discount switch (modification #368): Whole note or Each line, both on the portal's tiers.

const tier = (minimum: number, maximum: number, discount: number) => ({
  minimum,
  maximum,
  tier: `${minimum}-${maximum}`,
  discount,
});
const workbookTable = [
  tier(1, 1, 0),
  tier(2, 5, 0.05),
  tier(6, 10, 0.1),
  tier(11, 20, 0.15),
  tier(21, 30, 0.2),
  tier(31, 40, 0.22),
  tier(41, 100, 0.25),
];
const portalTable = (over: Record<string, number> = {}) => [
  ...workbookTable.slice(0, 6),
  tier(41, 50, over['41'] ?? 0.25),
  tier(51, 60, over['51'] ?? 0.27),
  tier(61, 70, over['61'] ?? 0.29),
];
const washer = {
  category: 'Freestanding Washing Machine',
  batchRate: 60,
  standardRate: 95.2,
  minimumRate: 35,
};

// --- Delivery + Installation job engine -----------------------------------------------------
const master = (
  basis: 'invoice' | 'line' | undefined,
  discounts = portalTable(),
): EngineMaster => ({
  deliveryInstall: { categories: [], discounts: [] },
  install: { categories: [washer], discounts },
  transport: [{ region: 'Dubai', roundTrip: 60 }],
  csidoFlat: 0,
  ...(basis ? { installTierBasis: basis } : {}),
});
const note = (qtys: number[]) => ({
  region: 'Dubai',
  lines: qtys.map((qty) => ({
    qty,
    type: 'CSIII' as const,
    pricingCategory: washer.category,
    installable: true,
  })),
});

test('job: whole note reads the portal tier on the note total (51 units = 27%)', () => {
  const r = priceDeliveryNote(master('invoice'), note([20, 20, 11]));
  assert.deepEqual(
    r.lines.map((l) => l.revenue),
    [876, 876, 481.8],
  );
  assert.equal(r.totals.CSIII, 2233.8);
});

test('job: the default basis is the whole note', () => {
  const a = priceDeliveryNote(master(undefined), note([20, 20, 11])).totals.CSIII;
  const b = priceDeliveryNote(master('invoice'), note([20, 20, 11])).totals.CSIII;
  assert.equal(a, b);
});

test('job: each line reads its own quantity (20 and 11 units = 15%)', () => {
  const r = priceDeliveryNote(master('line'), note([20, 20, 11]));
  assert.deepEqual(
    r.lines.map((l) => l.revenue),
    [1020, 1020, 561],
  );
  assert.match(r.lines[0]!.note, /20 units on this line/);
});

test('job: editing the 51-60 row in the master moves the whole note, not each line', () => {
  const at = (rate: number, basis: 'invoice' | 'line') =>
    priceDeliveryNote(master(basis, portalTable({ '51': rate })), note([20, 20, 11])).totals.CSIII;
  assert.equal(at(0.25, 'invoice'), 2295);
  assert.equal(at(0.2, 'invoice'), 2448);
  assert.equal(at(0.2, 'line'), 2601);
});

test('job: the AED 35 minimum rate holds whatever the tier', () => {
  const r = priceDeliveryNote(master('invoice', portalTable({ '51': 0.9 })), note([20, 20, 11]));
  assert.equal(r.lines[0]!.netRate, 35);
});

// --- Revenue Dashboard -----------------------------------------------------------------------
const noTransport = {
  dailyCap: false,
  deliveryOnlyCap: false,
  mixedInvoiceTransport: true,
  maxTrips: 4,
} as TransportRules;
const wbLine = (id: string, qty: number, wb: number): RateLine =>
  ({
    id,
    jobType: 'CSIII',
    invDelNo: '16101592',
    qty,
    unitPrice: wb / qty,
    workbookRevenue: wb,
    remarks: null,
    billingCode: null,
    originalJobValue: 0,
    year: 2026,
    monthNo: 10,
    pricing: {
      applianceCategory: washer.category,
      crewSize: 2,
      city: 'DUBAI',
      discountRate: 0.25,
      before: { revenue: null, transport: null },
    },
  }) as unknown as RateLine;
const v3 = {
  ...DEFAULT_PRICING_RULES,
  logicVersion: 3 as const,
  install: { ...DEFAULT_PRICING_RULES.install, categories: [washer], discounts: workbookTable },
};
const revenue = (basis: 'invoice' | 'line' | undefined, tiers = portalTable()) => {
  const out = computeRevenue(
    {
      lines: [wbLine('a', 20, 900), wbLine('b', 20, 900), wbLine('c', 11, 495)],
      transportLines: [],
      sheetRows: [],
      transportRules: noTransport,
      installTierBasis: basis,
      installTiers: tiers,
    },
    v3,
    overlayRates(v3, ratesOf(v3)),
  ).revenue;
  return ['a', 'b', 'c'].map((id) => out.get(id));
};

test('dashboard: whole note follows the portal tier, same as the job', () => {
  assert.deepEqual(revenue('invoice'), [876, 876, 481.8]);
});

test('dashboard: each line re-prices on its own quantity, same as the job', () => {
  assert.deepEqual(revenue('line'), [1020, 1020, 561]);
});

test('dashboard: editing a master row moves the dashboard like the job', () => {
  assert.deepEqual(revenue('invoice', portalTable({ '51': 0.25 })), [900, 900, 495]);
  assert.deepEqual(revenue('invoice', portalTable({ '51': 0.2 })), [960, 960, 528]);
});

test('dashboard: with no portal tiers given the workbook figures stay as they are', () => {
  assert.deepEqual(revenue('line', []), [900, 900, 495]);
});

test('portalInstallTiers maps the master rows and sorts them by minimum', () => {
  const t = portalInstallTiers({
    dandi: { discounts: [] },
    install: {
      discounts: [
        { min: 51, max: 60, label: '51-60', rate: 0.27 },
        { min: 1, max: 1, label: '1', rate: 0 },
      ],
    },
  });
  assert.deepEqual(
    t?.map((x) => x.minimum),
    [1, 51],
  );
  assert.equal(portalInstallTiers(undefined), undefined);
});
