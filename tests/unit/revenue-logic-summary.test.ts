import assert from 'node:assert/strict';
import test from 'node:test';
import { dandiPricingDefault } from '../../packages/db/src/pricing-config-defaults.js';
import {
  buildLogicSummary,
  buildWorkedExample,
  rulesOfBatch,
  type LogicSummaryLine,
} from '../../apps/api/src/revenue-dashboard/logic-summary.js';

const batch = {
  id: 'b1',
  fileName: 'master.xlsm',
  uploadedAt: new Date('2026-10-16T00:00:00Z'),
  summary: {},
} as never;

const line = (over: Partial<LogicSummaryLine>): LogicSummaryLine => ({
  jobType: 'CSIDO',
  invDelNo: '1',
  customer: 'ACME',
  orderDate: '2026-08-02',
  qty: 1,
  unitPrice: 0,
  revenue: 0,
  remarks: null,
  billingCode: null,
  pricing: null,
  ...over,
});

test('buildLogicSummary explains extra CSIDO lines under one paid line', () => {
  {
    const lines = [
      line({ jobType: 'CSIDI', revenue: 57, qty: 1 }),
      line({ revenue: 100 }),
      line({ revenue: 0 }),
      line({ revenue: 0 }),
      line({ jobType: 'CSIJW', invDelNo: '2', revenue: 0 }),
    ];
    const out = buildLogicSummary(batch, lines, dandiPricingDefault);
    assert.equal(out.totals.lines, 5);
    assert.equal(out.totals.revenue, 157);
    assert.equal(out.zeroRevenue.lines, 3);
    assert.equal(out.zeroRevenue.explainedLines, 2);
    assert.equal(out.zeroRevenue.otherLines, 1);
    assert.deepEqual(out.zeroRevenue.byMonth, [{ period: '2026-08', lines: 3 }]);
    assert.equal(out.example?.invoice, '1');
    assert.equal(out.example?.total, 157);
  }
});

test('master rates come from the D+I pricing master, VAT-inclusive, flat rates from D+I Admin Entry', () => {
  const out = buildLogicSummary(batch, [line({})], dandiPricingDefault);
  const m = out.master;
  assert.equal(m.vatIncluded, true);
  assert.deepEqual(
    m.deliveryInstall.categories.map((c) => c.standardRate),
    [100, 100, 120, 100],
  );
  assert.deepEqual(
    m.jobRates.map((r) => [r.jobType, r.price]),
    [
      ['CSIJW', 100],
      ['CSIDO', 100],
      ['CSIJO', 125],
      ['RWR', 60],
    ],
  );
});

test('buildWorkedExample covers any job type and orders lines by type', () => {
  const rules = rulesOfBatch(batch);
  const ex = buildWorkedExample(rules, '77', [
    line({ jobType: 'CSIJO', invDelNo: '77', qty: 2, unitPrice: 125, revenue: 250 }),
    line({ jobType: 'CSIJW', invDelNo: '77', qty: 1, unitPrice: 100, revenue: 100 }),
  ]);
  assert.deepEqual(
    ex.lines.map((l) => l.jobType),
    ['CSIJW', 'CSIJO'],
  );
  assert.equal(ex.lines[1]?.how, '2 x AED 125 per job');
  assert.equal(ex.total, 350);
});

test('the worked example carries the invoice Ref DocNo, from pricing or the line', () => {
  const rules = rulesOfBatch(batch);
  const install = buildWorkedExample(rules, '5', [
    line({
      jobType: 'CSIDI',
      invDelNo: '5',
      pricing: { refDocNo: 'CSOSC - 16100001', before: {} } as never,
    }),
    line({
      jobType: 'CSIDO',
      invDelNo: '5',
      pricing: { refDocNo: 'CSOSC - 16100001', before: {} } as never,
    }),
  ]);
  assert.equal(install.refDocNo, 'CSOSC - 16100001');
  const repair = buildWorkedExample(rules, '6', [
    line({ jobType: 'CSIJW', invDelNo: '6', refDocNo: 'Direct' }),
  ]);
  assert.equal(repair.refDocNo, 'Direct');
  assert.equal(buildWorkedExample(rules, '7', [line({ invDelNo: '7' })]).refDocNo, null);
});

test('the worked example carries the invoice Cust Code, from pricing or the line', () => {
  const rules = rulesOfBatch(batch);
  const install = buildWorkedExample(rules, '5', [
    line({
      jobType: 'CSIDI',
      invDelNo: '5',
      pricing: { custCode: '191065', before: {} } as never,
    }),
  ]);
  assert.equal(install.custCode, '191065');
  const repair = buildWorkedExample(rules, '6', [
    line({ jobType: 'CSIJW', invDelNo: '6', custCode: '200114' }),
  ]);
  assert.equal(repair.custCode, '200114');
  assert.equal(buildWorkedExample(rules, '7', [line({ invDelNo: '7' })]).custCode, null);
});

test('original CSIJO job with an ERP value is tagged, not shown as qty x rate', () => {
  const rules = rulesOfBatch(batch);
  const ex = buildWorkedExample(rules, '16100997', [
    line({
      jobType: 'CSIJO',
      invDelNo: '16100997',
      qty: 7,
      unitPrice: 119,
      revenue: 2241.75,
      originalJobValue: 2241.75,
    }),
  ]);
  assert.equal(
    ex.lines[0]?.how,
    'Actual ERP job value AED 2,241.75 (original job; not rate x quantity)',
  );
});

test('CSIDI tier and batch rate use the invoice total; transport sits on the first line', () => {
  const rules = { ...rulesOfBatch(batch), logicVersion: 3 as const };
  const pricing = (cat: string, base: number, net: number, transport: number, first: boolean) =>
    ({
      applianceCategory: cat,
      baseUnitRate: base,
      netUnitRate: net,
      discountRate: 0,
      transportCharge: transport,
      invoiceCsidiQty: 5,
      invoiceHasCsido: false,
      firstOfType: first,
      crewSize: 2,
      city: 'DXB',
      before: {},
    }) as never;
  const ex = buildWorkedExample(rules, '16101385', [
    line({
      jobType: 'CSIDI',
      invDelNo: '16101385',
      qty: 1,
      unitPrice: 57,
      revenue: 117,
      pricing: pricing('Freestanding Refrigerator', 60, 57, 60, true),
    }),
    line({
      jobType: 'CSIDI',
      invDelNo: '16101385',
      qty: 4,
      unitPrice: 76,
      revenue: 304,
      pricing: pricing('Freestanding Cooker', 80, 76, 0, false),
    }),
  ]);
  assert.equal(ex.total, 421);
  assert.match(ex.lines[1]?.how ?? '', /1 x AED 57 \(batch rate AED 60 less 5% volume discount\)/);
  assert.equal(ex.lines[0]?.check, undefined);
  assert.equal(ex.lines[1]?.check, undefined);
  assert.match(ex.notes[0] ?? '', /5 delivery \+ installation units.*batch rate.*2–5 units: 5%/);
  assert.match(ex.notes[1] ?? '', /AED 60 is charged once.*first/);
});

test('a trip left uncharged by the daily cap is explained, not blamed on the workbook row', () => {
  const rules = { ...rulesOfBatch(batch), logicVersion: 3 as const };
  const pricing = {
    applianceCategory: 'Freestanding Refrigerator',
    baseUnitRate: 60,
    netUnitRate: 57,
    discountRate: 0.05,
    transportCharge: 0,
    invoiceCsidiQty: 2,
    invoiceHasCsido: false,
    firstOfType: true,
    crewSize: 2,
    city: 'DXB',
    before: {},
  } as never;
  const row = line({
    jobType: 'CSIDI',
    invDelNo: '16101431',
    qty: 2,
    unitPrice: 57,
    revenue: 114,
    pricing,
  });
  const without = buildWorkedExample(rules, '16101431', [row]);
  assert.match(without.lines[0]?.check ?? '', /transport is missing/);
  const capped = buildWorkedExample(rules, '16101431', [row], 60);
  assert.match(capped.lines[0]?.check ?? '', /daily trip cap/);
  assert.equal(capped.lines[0]?.checkCause, 'Daily trip cap');
  assert.ok(capped.notes.some((n) => /daily trip cap leaves it uncharged/.test(n)));
  assert.equal(capped.total, 114);
});
