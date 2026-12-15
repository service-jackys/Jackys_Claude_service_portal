import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createDbPool } from '../../packages/db/src/client.js';
import { migrate } from '../../packages/db/src/migrate.js';
import {
  createImportBatch,
  insertRevenueLines,
  type RevenueLineInput,
} from '../../packages/db/src/revenue-dashboard.js';
import { clubbedJobs } from '../../apps/api/src/revenue-dashboard/clubbed-jobs.js';
import { buildClubbedJobsWorkbook } from '../../apps/api/src/revenue-dashboard/clubbed-export.js';

const databaseUrl = process.env.DATABASE_URL;

const line = (over: Partial<RevenueLineInput>): RevenueLineInput => ({
  sourceRow: 1,
  jobType: 'CSIDO',
  description: null,
  invDelNo: null,
  csoscOrderNo: null,
  orderDate: '2026-11-10',
  year: 2026,
  weekNo: 46,
  monthNo: 11,
  customer: 'Customer',
  lpoNo: null,
  csoscStatus: null,
  jobSheetStatus: 'Closed',
  salesPerson: 'Person',
  qty: 1,
  unitPrice: 100,
  revenue: 100,
  originalJobValue: 0,
  billingCode: null,
  salesChannel: 'HAA',
  costStatus: 'COST',
  remarks: null,
  ...over,
});

// Modification #396: the Clubbed jobs report lists every clubbed invoice and how its shared charge was split.
test(
  'Clubbed jobs lists each clubbed invoice with the shared charge split equally and follows the month filter',
  { skip: !databaseUrl, concurrency: false },
  async (context) => {
    try {
      await migrate();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ECONNREFUSED') {
        context.skip('PostgreSQL is not available');
        return;
      }
      throw error;
    }
    const real = createDbPool(databaseUrl);
    const client = await real.connect();
    try {
      await client.query('BEGIN');
      const profile = await client.query<{ id: string }>(
        `INSERT INTO profiles (email, display_name) VALUES ($1, 'Clubbed jobs') RETURNING id`,
        [`clubbed-jobs-${randomUUID()}@example.test`],
      );
      const batch = await createImportBatch(client as never, {
        kind: 'revenue',
        fileName: 'rev.xlsx',
        fileSha256: randomUUID(),
        rowCount: 5,
        totalAmount: 0,
        summary: {},
        uploadedBy: profile.rows[0].id,
      });
      await insertRevenueLines(client as never, batch.id, [
        // Invoice 9001: a flat AED 100 delivery fee on a three-salesman clubbed invoice (November).
        line({ sourceRow: 1, invDelNo: '9001', salesPerson: 'SANU', revenue: 100 }),
        line({
          sourceRow: 2,
          invDelNo: '9001',
          salesPerson: 'ABDUL',
          revenue: 0,
          unitPrice: 0,
        }),
        line({
          sourceRow: 3,
          invDelNo: '9001',
          salesPerson: 'PRASANTH',
          revenue: 0,
          unitPrice: 0,
        }),
        // Invoice 9002: one salesman only, so not a clubbed job.
        line({ sourceRow: 4, invDelNo: '9002', salesPerson: 'SANU', revenue: 100 }),
        // Invoice 9003: two salesmen in December.
        line({
          sourceRow: 5,
          invDelNo: '9003',
          salesPerson: 'A',
          revenue: 60,
          orderDate: '2026-12-02',
          monthNo: 12,
          weekNo: 49,
        }),
        line({
          sourceRow: 6,
          invDelNo: '9003',
          salesPerson: 'B',
          revenue: 0,
          unitPrice: 0,
          orderDate: '2026-12-02',
          monthNo: 12,
          weekNo: 49,
        }),
      ]);
      const nov = await clubbedJobs(client as never, batch.id, { year: '2026', month: '11' });
      assert.equal(nov.totals.invoices, 1);
      const inv = nov.invoices[0]!;
      assert.equal(inv.invoice, '9001');
      assert.equal(inv.salesmen.length, 3);
      assert.equal(inv.shared, 100);
      assert.deepEqual(
        inv.salesmen.map((s) => s.share),
        [33.33, 33.33, 33.34],
      );
      // the credited amounts add up to the invoice revenue
      assert.equal(
        Math.round(inv.salesmen.reduce((t, s) => t + s.credited, 0) * 100) / 100,
        inv.revenue,
      );
      assert.equal(inv.revenue, 100);

      const all = await clubbedJobs(client as never, batch.id, {});
      assert.deepEqual(
        all.invoices.map((i) => i.invoice),
        ['9001', '9003'],
      );
      assert.equal(all.totals.salesmen, 5);
      assert.equal(all.totals.shared, 160);

      const dec = await clubbedJobs(client as never, batch.id, { month: '12' });
      assert.deepEqual(
        dec.invoices.map((i) => i.invoice),
        ['9003'],
      );
      assert.equal(dec.invoices[0]!.eachShare, 30);

      const none = await clubbedJobs(client as never, batch.id, { month: '10' });
      assert.equal(none.totals.invoices, 0);

      // the Excel download holds one row per salesman per clubbed invoice
      const file = await buildClubbedJobsWorkbook(all, 'All data', 'rev.xlsx');
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(file as never);
      const ws = wb.getWorksheet('Clubbed jobs')!;
      assert.equal(ws.getCell('A5').value, '9001');
      assert.equal(ws.getCell('E5').value, 'SANU');
      assert.equal(ws.getCell('G5').value, 33.33);
      assert.equal(ws.getCell('A9').value, '9003');
    } finally {
      await client.query('ROLLBACK');
      client.release();
      await real.end();
    }
  },
);
