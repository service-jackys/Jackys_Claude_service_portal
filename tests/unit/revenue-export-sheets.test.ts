import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import {
  buildRevenueReportWorkbook,
  type RevenueReportData,
} from '../../apps/api/src/revenue-dashboard/export.js';

const group = (revenue: number, jobs: number) => ({
  totals: { revenue, jobs, qty: jobs },
  rows: [],
});

const line = (over: Record<string, unknown>) => ({
  orderDate: '2026-08-02',
  year: 2026,
  month: 8,
  weekNo: 31,
  jobType: 'CSIJW',
  invDelNo: '1',
  csoscOrderNo: '16100001',
  customer: 'ACME',
  salesChannel: 'INS',
  salesPerson: 'SHIVA',
  orderStatus: 'Approved',
  jobSheetStatus: '',
  billingCode: 'SERV-REPAIR-WAR',
  costStatus: 'READY',
  qty: 2,
  unitPrice: 100,
  originalJobValue: 0,
  revenue: 200,
  remarks: 'HISENSE WASHING MACHINE\nWFVB7012MT NOT WORKING',
  pricing: null,
  ...over,
});

test('export splits jobs into repair and delivery & install sheets', async () => {
  const lines = [
    line({ refDocNo: 'CSOSC - 16100001' }),
    line({ jobType: 'CSIJO', invDelNo: '2', qty: 1, unitPrice: 119, revenue: 119 }),
    line({
      jobType: 'CSIDO',
      invDelNo: '3',
      qty: 1,
      unitPrice: 0,
      revenue: 100,
      pricing: {
        erpCategory: 'Cooking',
        pricingType: 'Delivery',
        refDocNo: 'CSOSC - 16100003',
        before: {},
      },
    }),
  ];
  const data = {
    batch: { fileName: 'x.xlsm', uploadedAt: new Date(), summary: {} },
    filters: {},
    total: group(419, 3),
    monthly: { totals: group(419, 3).totals, cells: [] },
    weekly: { totals: group(419, 3).totals, cells: [] },
    channel: group(419, 3),
    salesPerson: group(419, 3),
    customer: group(419, 3),
    billingCode: group(419, 3),
    exceptions: { totals: group(419, 3).totals, exceptions: [] },
    lines,
  } as unknown as RevenueReportData;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await buildRevenueReportWorkbook(data)) as unknown as ArrayBuffer);
  const names = wb.worksheets.map((w) => w.name);
  for (const n of ['Jobs', 'Delivery & Install', 'Source detail']) assert.ok(names.includes(n), n);
  assert.ok(!names.includes('What-ifs'));
  const jobs = wb.getWorksheet('Jobs')!;
  const di = wb.getWorksheet('Delivery & Install')!;
  // band row + header row + data rows + total row
  assert.equal(jobs.rowCount, 2 + 2 + 1);
  assert.equal(di.rowCount, 2 + 1 + 1);
  const header = (ws: ExcelJS.Worksheet) => (ws.getRow(2).values as unknown[]).slice(1);
  assert.ok(header(jobs).includes('Appliance (from remarks)'));
  assert.ok(header(di).includes('Category'));
  assert.ok(!header(jobs).includes('Unit price'), 'Jobs has no Unit price column');
  const rev = header(jobs).indexOf('Revenue (AED)') + 1;
  assert.equal(Number(jobs.getRow(3).getCell(rev).value), 200);
  assert.equal(
    jobs.getRow(3).getCell(header(jobs).indexOf('Appliance (from remarks)') + 1).value,
    'Washing machine / dryer',
  );
  // Accounts need the workbook's Ref doc no on the review sheets too.
  const refCol = (ws: ExcelJS.Worksheet) => header(ws).indexOf('Ref doc no') + 1;
  assert.ok(refCol(jobs) > 0, 'Jobs has Ref doc no');
  const detail = wb.getWorksheet('Source detail')!;
  assert.ok(refCol(detail) > 0, 'Source detail has Ref doc no');
  assert.equal(jobs.getRow(3).getCell(refCol(jobs)).value, 'CSOSC - 16100001');
  assert.equal(detail.getRow(3).getCell(refCol(detail)).value, 'CSOSC - 16100003');
});

test('export: a trip the daily cap left uncharged is not listed as a transport pricing difference', async () => {
  const { enrichLine } = await import('../../apps/api/src/revenue-dashboard/pricing-logic.js');
  const { DEFAULT_PRICING_RULES } =
    await import('../../apps/api/src/revenue-dashboard/pricing-logic.js');
  const rules = { ...DEFAULT_PRICING_RULES, logicVersion: 3 as const };
  const pricing = {
    erpCategory: 'Refrigerator',
    applianceCategory: 'Freestanding Refrigerator',
    invoiceCsidiQty: 2,
    invoiceHasCsido: false,
    invoiceHasCsidi: true,
    firstOfType: true,
    transportCharge: 0,
    refDocNo: 'CSOSC - 1',
    before: {},
  };
  const base = {
    jobType: 'CSIDI',
    qty: 2,
    unitPrice: 0,
    revenue: 0,
    remarks: null,
    billingCode: null,
    pricing,
  } as never;
  const full = enrichLine(rules, base);
  assert.ok(full.rebuilt !== null && full.transport !== null && full.transport > 0);
  // The workbook row has the labour but no transport (the cap left it uncharged).
  const revenue = full.rebuilt - full.transport;
  const lines = [
    line({ jobType: 'CSIDI', invDelNo: '77', qty: 2, unitPrice: 0, revenue, pricing }),
  ];
  const mk = (cappedTrips?: Map<string, number>) =>
    ({
      batch: { fileName: 'x.xlsm', uploadedAt: new Date(), summary: { pricingRules: rules } },
      filters: {},
      total: group(revenue, 1),
      monthly: { totals: group(revenue, 1).totals, cells: [] },
      weekly: { totals: group(revenue, 1).totals, cells: [] },
      channel: group(revenue, 1),
      salesPerson: group(revenue, 1),
      customer: group(revenue, 1),
      billingCode: group(revenue, 1),
      exceptions: { totals: group(revenue, 1).totals, exceptions: [] },
      lines,
      cappedTrips,
    }) as unknown as RevenueReportData;
  const cause = async (data: RevenueReportData) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await buildRevenueReportWorkbook(data)) as unknown as ArrayBuffer);
    const detail = wb.getWorksheet('Source detail')!;
    const col = (detail.getRow(2).values as unknown[]).slice(1).indexOf('Why they differ') + 1;
    return detail.getRow(3).getCell(col).value;
  };
  assert.equal(await cause(mk()), 'CSIDI transport');
  assert.equal(await cause(mk(new Map([['77', full.transport!]]))), 'Daily trip cap');
  // A capped invoice whose difference is something else keeps its own cause.
  assert.equal(await cause(mk(new Map([['77', full.transport! + 50]]))), 'CSIDI transport');
});

test('export: Summary and Logic say which transport rules apply, and capped transport is listed once per invoice', async () => {
  const { DEFAULT_PRICING_RULES } =
    await import('../../apps/api/src/revenue-dashboard/pricing-logic.js');
  const rules = { ...DEFAULT_PRICING_RULES, logicVersion: 3 as const };
  const pricing = {
    erpCategory: 'Refrigerator',
    applianceCategory: 'Freestanding Refrigerator',
    invoiceCsidiQty: 2,
    invoiceHasCsido: false,
    invoiceHasCsidi: true,
    firstOfType: true,
    transportCharge: 0,
    refDocNo: 'CSOSC - 1',
    before: {},
  };
  // Invoice 77 has two job lines and 60 of transport left uncharged; invoice 78 is not capped.
  const lines = [
    line({ jobType: 'CSIDI', invDelNo: '77', qty: 1, unitPrice: 100, revenue: 100, pricing }),
    line({ jobType: 'CSIDI', invDelNo: '77', qty: 1, unitPrice: 100, revenue: 100, pricing }),
    line({ jobType: 'CSIDI', invDelNo: '78', qty: 1, unitPrice: 100, revenue: 100, pricing }),
  ];
  const data = {
    batch: { fileName: 'x.xlsm', uploadedAt: new Date(), summary: { pricingRules: rules } },
    filters: {},
    total: group(300, 3),
    monthly: { totals: group(300, 3).totals, cells: [] },
    weekly: { totals: group(300, 3).totals, cells: [] },
    channel: group(300, 3),
    salesPerson: group(300, 3),
    customer: group(300, 3),
    billingCode: group(300, 3),
    exceptions: { totals: group(300, 3).totals, exceptions: [] },
    lines,
    cappedTrips: new Map([['77', 60]]),
    tripInfo: new Map([
      ['77', { rank: 3, trips: 3, charge: 60, charged: false }],
      ['78', { rank: 1, trips: 1, charge: 90, charged: true }],
    ]),
    transportRules: {
      label: 'Transport rules: new master logic (2-trip daily cap, delivery-only outside the cap)',
      dailyCap: true,
      deliveryOnlyCap: false,
      mixedInvoiceTransport: true,
      maxTrips: 2,
    },
  } as unknown as RevenueReportData;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await buildRevenueReportWorkbook(data)) as unknown as ArrayBuffer);

  const summary = wb.getWorksheet('Summary')!;
  const text = (sheet: ExcelJS.Worksheet) => {
    const out: string[] = [];
    sheet.eachRow((row) =>
      out.push(String(row.values ? (row.values as unknown[]).join(' | ') : '')),
    );
    return out.join('\n');
  };
  assert.match(text(summary), /Transport rules \| Transport rules: new master logic/);
  assert.match(
    text(summary),
    /Daily trip cap on \(at most 2 trips per salesperson per day are charged\)/,
  );
  assert.match(text(summary), /60\.00 on 1 invoice in this report/);
  // Revenue rows keep their place (rows 9 and 10 are formatted as money).
  assert.equal(summary.getCell('A9').value, 'Revenue (AED)');

  const headers = (sheet: ExcelJS.Worksheet) => (sheet.getRow(2).values as unknown[]).slice(1);
  const di = wb.getWorksheet('Delivery & Install')!;
  const detail = wb.getWorksheet('Source detail')!;
  const column = (sheet: ExcelJS.Worksheet, name: string) => {
    const at = headers(sheet).indexOf(name) + 1;
    assert.ok(at > 0, `${sheet.name} has ${name}`);
    return [3, 4, 5].map((r) => sheet.getRow(r).getCell(at).value);
  };
  // Once on the first line of invoice 77, not again on its second line, nothing on invoice 78.
  assert.deepEqual(column(detail, 'Transport not charged (AED)'), [60, null, null]);
  assert.deepEqual(column(detail, 'Trip no. of day'), [3, '', 1]);
  const notes = column(di, 'Transport note / remarks').map(String);
  assert.match(
    notes[0]!,
    /^Trip 3 of 3 that day: transport AED 60 not charged \(only the 2 highest charges a day are charged\)\./,
  );
  assert.match(notes[2]!, /^Trip 1 of 1 that day: transport AED 90 charged\./);

  // Every line adds up: labour plus transport is the revenue.
  const labour = column(di, 'Labour (AED)').map(Number);
  const transport = column(di, 'Transport (AED)').map(Number);
  assert.deepEqual(
    labour.map((v, i) => v + transport[i]!),
    column(di, 'Revenue (AED)').map(Number),
  );

  // Technical and audit columns: not on the review sheet, still one lookup away.
  for (const h of ['Revenue basis', 'Rebuilt from rules (AED)', 'Why they differ']) {
    assert.ok(!headers(di).includes(h), `${h} is not on Delivery & Install`);
    assert.ok(headers(detail).includes(h), `${h} is on Source detail`);
  }

  assert.match(text(wb.getWorksheet('Revenue Logic')!), /2-trip daily cap/);
  assert.match(text(wb.getWorksheet('Revenue Logic')!), /Daily trip cap on/);
});

test('export: new fridge logic is named on the Summary, with litres, plug and workbook figure per line', async () => {
  const lines = [
    line({
      id: '7',
      jobType: 'CSIDI',
      invDelNo: 'F1',
      qty: 3,
      unitPrice: 0,
      revenue: 90,
      workbookRevenue: 156.75,
      pricing: {
        applianceCategory: 'Freestanding Refrigerator',
        erpModels: 'F350',
        pricingType: 'CSIDI',
        before: {},
      },
    }),
    line({
      id: '8',
      jobType: 'CSIDI',
      invDelNo: 'C1',
      qty: 1,
      unitPrice: 0,
      revenue: 135,
      workbookRevenue: 120,
      pricing: { applianceCategory: 'Freestanding Cooker', pricingType: 'CSIDI', before: {} },
    }),
  ];
  const data = {
    batch: { fileName: 'x.xlsm', uploadedAt: new Date(), summary: {} },
    filters: {},
    total: group(225, 2),
    monthly: { totals: group(225, 2).totals, cells: [] },
    weekly: { totals: group(225, 2).totals, cells: [] },
    channel: group(225, 2),
    salesPerson: group(225, 2),
    customer: group(225, 2),
    billingCode: group(225, 2),
    exceptions: { totals: group(225, 2).totals, exceptions: [] },
    lines,
    fridgeLogic: {
      settings: { smallBase: 30, smallOver10: 20, smallMinimum: 20, optionB: true, plugAmount: 15 },
      rates: { market: 100, special: 60 },
      workbook: 276.75,
      portal: 225,
      byLine: new Map([
        [
          '7',
          {
            litres: 350,
            source: 'description',
            defaultLitres: false,
            rule: '3 units: base',
            large: false,
          },
        ],
      ]),
      plugByLine: new Map([['8', { qty: 1, amount: 15 }]]),
      defaultLines: 0,
    },
  } as unknown as RevenueReportData;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await buildRevenueReportWorkbook(data)) as unknown as ArrayBuffer);
  const text: string[] = [];
  wb.getWorksheet('Summary')!.eachRow((r) => text.push(r.values!.toString()));
  const all = text.join('\n');
  assert.ok(all.includes('NEW FRIDGE LOGIC IN FORCE'));
  assert.ok(all.includes('base (AED 30)'));
  assert.ok(all.includes('AED 15 x quantity'));
  assert.ok(all.includes('For reference: workbook against portal (AED)'));
  assert.ok(all.includes('Workbook 276.75  |  Portal 225.00  |  Difference -51.75'));
  assert.ok(!wb.getWorksheet('Rate changes'));
  const di = wb.getWorksheet('Delivery & Install')!;
  const head = (di.getRow(2).values as unknown[]).slice(1).map(String);
  for (const h of ['Fridge litres', 'Transport note / remarks', 'Repair material (AED)'])
    assert.ok(head.includes(h), h);
  assert.ok(!head.includes('Workbook revenue (AED)'));
  // A delivery line's labour, transport and plug add up to its revenue.
  for (const r of [3, 4]) {
    const n = (h: string) => Number(di.getRow(r).getCell(head.indexOf(h) + 1).value ?? 0);
    assert.equal(
      n('Labour (AED)') + n('Transport (AED)') + n('Repair material (AED)'),
      n('Revenue (AED)'),
    );
  }
  const litres = head.indexOf('Fridge litres') + 1;
  assert.equal(di.getRow(3).getCell(litres).value, 350);
  const plug = head.indexOf('Repair material (AED)') + 1;
  assert.equal(di.getRow(4).getCell(plug).value, 15);
});
