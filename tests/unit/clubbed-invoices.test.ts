import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeTransport,
  NEW_MASTER_RULES,
  splitEqually,
  summarise,
  type SheetRow,
} from '../../apps/api/src/revenue-dashboard/transport-rules.js';
import {
  applyCreditsToGroup,
  invoiceCredit,
  invoiceCredits,
} from '../../apps/api/src/revenue-dashboard/credit.js';

let n = 0;
function row(
  inv: number,
  type: string,
  revenue: number,
  o: { t?: number; qty?: number; date?: string; sm?: string } = {},
): SheetRow {
  n += 1;
  return {
    rowNo: n,
    data: {
      'Inv/Del No': inv,
      Date: o.date ?? '2026-11-03',
      Salesman: o.sm ?? 'A',
      'Pricing Type': type,
      'Calc Qty': o.qty ?? 1,
      'Transport Charge': o.t ?? 0,
      'Proposed Revenue': revenue,
    },
  };
}
const find = (c: ReturnType<typeof computeTransport>, k: string) =>
  c.invoices.find((i) => i.invoice === k)!;

test('splitEqually: equal parts to the fils, the last takes the remainder', () => {
  assert.deepEqual(splitEqually(100, 2), [50, 50]);
  assert.deepEqual(splitEqually(100, 3), [33.33, 33.33, 33.34]);
  assert.deepEqual(splitEqually(0, 2), [0, 0]);
});

test('clubbed trip: one trip in each salesman’s own day, charge split equally', () => {
  const rows = [
    row(2001, 'CSIDI', 174, { t: 60, qty: 2, sm: 'A' }),
    row(2001, 'CSIDI', 100, { sm: 'B' }),
  ];
  const c = computeTransport(rows, NEW_MASTER_RULES);
  const i = find(c, '2001');
  assert.deepEqual(i.salesmen, ['A', 'B']);
  assert.deepEqual(
    i.shares.map((s) => [s.salesperson, s.share, s.rank, s.charged]),
    [
      ['A', 30, 1, true],
      ['B', 30, 1, true],
    ],
  );
  assert.equal(i.scenario, 60);
  assert.equal(i.notCharged, 0);
  assert.equal(c.trips.length, 2);
});

test('a share ranks within its own salesman’s 2 highest; the lower share is dropped first', () => {
  const rows = [
    row(3001, 'CSIDI', 204, { t: 90, qty: 2, sm: 'A' }),
    row(3002, 'CSIDI', 174, { t: 60, qty: 2, sm: 'A' }),
    // clubbed A + B: 60 -> 30 each. A's day already holds 90 and 60, so A's 30 is his third and drops.
    row(3003, 'CSIDI', 174, { t: 60, qty: 2, sm: 'A' }),
    row(3003, 'CSIDI', 100, { sm: 'B' }),
  ];
  const c = computeTransport(rows, NEW_MASTER_RULES);
  const i = find(c, '3003');
  assert.deepEqual(
    i.shares.map((s) => [s.salesperson, s.share, s.rank, s.charged]),
    [
      ['A', 30, 3, false],
      ['B', 30, 1, true],
    ],
  );
  assert.equal(i.scenario, 30);
  assert.equal(i.notCharged, 30);
  assert.equal(find(c, '3001').charged, true);
  assert.equal(find(c, '3002').charged, true);
  const s = summarise(c, { CSIJW: 0, CSIJO: 0 }, () => true, 2);
  assert.equal(s.tripsNotCharged, 1);
  assert.equal(s.droppedCharges, 30);
});

test('a single-salesman invoice behaves as before', () => {
  const rows = [row(4001, 'CSIDI', 174, { t: 60, qty: 2 })];
  const i = find(computeTransport(rows, NEW_MASTER_RULES), '4001');
  assert.equal(i.shares.length, 0);
  assert.equal(i.scenario, 60);
});

const L = (id: string, type: string, sm: string, revenue: number) => ({
  id,
  invDelNo: '5001',
  jobType: type,
  salesPerson: sm,
  revenue,
  qty: 1,
});

test('credit: flat delivery fee on a clubbed CSIDO invoice is split 50/50', () => {
  const c = invoiceCredit('5001', [L('1', 'CSIDO', 'A', 100), L('2', 'CSIDO', 'B', 0)], {
    carrier: 'CSIDO',
    scenario: 100,
  })!;
  assert.deepEqual(c.deltas, [
    { salesPerson: 'A', delta: -50 },
    { salesPerson: 'B', delta: 50 },
  ]);
  assert.equal(c.pool, 100);
  assert.equal(c.mixed, false);
});

test('credit: three salesmen share 100 as 33.33 / 33.33 / 33.34', () => {
  const c = invoiceCredit(
    '5001',
    [L('1', 'CSIDO', 'A', 100), L('2', 'CSIDO', 'B', 0), L('3', 'CSIDO', 'C', 0)],
    { carrier: 'CSIDO', scenario: 100 },
  )!;
  assert.deepEqual(
    c.credited.map((x) => x.revenue),
    [33.33, 33.33, 33.34],
  );
});

test('credit: a dropped trip share credits that salesman nothing', () => {
  const c = invoiceCredit(
    '5001',
    [L('1', 'CSIDI', 'A', 134), L('2', 'CSIDI', 'B', 100)],
    {
      carrier: 'CSIDI',
      scenario: 30,
      shares: [
        { salesperson: 'A', share: 30, charged: false },
        { salesperson: 'B', share: 30, charged: true },
      ],
    },
  )!;
  // A's line carried 34 of transport in the stored revenue; only B's share is charged (30).
  assert.equal(c.pool, 30);
  assert.deepEqual(
    c.deltas.map((d) => d.salesPerson),
    ['A', 'B'],
  );
  assert.equal(c.credited.reduce((t, x) => t + x.revenue, 0), 234);
});

test('credit: delivery + installation lines of different salesmen are flagged', () => {
  const c = invoiceCredit('5001', [L('1', 'CSIDI', 'A', 160), L('2', 'CSIDO', 'B', 60)], {
    carrier: 'CSIDI',
    scenario: 60,
  })!;
  assert.equal(c.mixed, true);
});

test('credit: one salesman means nothing to share', () => {
  assert.equal(invoiceCredit('5001', [L('1', 'CSIDO', 'A', 100)], null), null);
  assert.deepEqual(invoiceCredits([L('1', 'CSIDO', 'A', 100)], () => null), []);
});

test('credited group: totals unchanged, filter by salesman respected', () => {
  const credit = invoiceCredit('5001', [L('1', 'CSIDO', 'A', 100), L('2', 'CSIDO', 'B', 0)], {
    carrier: 'CSIDO',
    scenario: 100,
  })!;
  const rows = [
    { key: 'A', revenue: 100, jobs: 1, qty: 1 },
    { key: 'B', revenue: 0, jobs: 1, qty: 1 },
  ];
  const out = applyCreditsToGroup(rows, [credit], () => true);
  assert.equal(out.reduce((t, r) => t + r.revenue, 0), 100);
  assert.deepEqual(out.map((r) => r.revenue), [50, 50]);
  assert.deepEqual(applyCreditsToGroup(rows, [credit], () => false).map((r) => r.revenue), [100, 0]);
  const only = applyCreditsToGroup([{ key: 'B', revenue: 0, jobs: 1, qty: 1 }], [credit], () => true, 'B');
  assert.deepEqual(only.map((r) => [r.key, r.revenue]), [['B', 50]]);
});

test('credit: shared lists each salesman’s share of the charge alone, without unit prices', () => {
  const c = invoiceCredit('5001', [L('1', 'CSIDO', 'A', 100), L('2', 'CSIDO', 'B', 0)], {
    carrier: 'CSIDO',
    scenario: 100,
  })!;
  assert.deepEqual(c.shared, [
    { salesPerson: 'A', amount: 50 },
    { salesPerson: 'B', amount: 50 },
  ]);
  assert.equal(c.anchorId, '1');
});
