import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createDiJobService } from '../../apps/api/src/dandi-jobs/jobs-service.js';
import { createDbPool } from '../../packages/db/src/client.js';
import { migrate } from '../../packages/db/src/migrate.js';

const databaseUrl = process.env.DATABASE_URL;

test(
  'Create job from a Compare with Excel line: the workbook lines pre-fill a job that pairs with its Excel line once completed',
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
    const pool = createDbPool(databaseUrl);
    const tag = randomUUID().slice(0, 8).toUpperCase();
    const custCode = `PFE${tag}`;
    const branchName = `Prefill Branch ${tag}`;
    const salesmanName = `Prefill Salesman ${tag}`;
    const fridge = `PFF-${tag}`;
    const note = `PFN-${tag}`;
    let batchId: string | null = null;
    try {
      const profile = await pool.query<{ id: string }>(
        `INSERT INTO profiles (email, display_name) VALUES ($1, 'D&I prefill test') RETURNING id`,
        [`pf-${randomUUID()}@example.test`],
      );
      const profileId = profile.rows[0]!.id;
      await pool.query(`INSERT INTO salesmen (name, sales_channel) VALUES ($1, 'JDI')`, [
        salesmanName,
      ]);
      await pool.query(
        `INSERT INTO b2b_branches (cust_code, branch_name, salesman) VALUES ($1, $2, $3)`,
        [custCode, branchName, salesmanName],
      );
      await pool.query(
        `INSERT INTO stock_master (item_code, item_desc, main_group, group_name, brand)
         VALUES ($1, 'Prefill test fridge', 'MDA', 'FRIDGE', 'TESTBRAND')`,
        [fridge],
      );
      const batch = await pool.query<{ id: string }>(
        `INSERT INTO revenue_import_batches (kind, file_name, file_sha256, is_active)
         VALUES ('revenue', $1, $2, true) RETURNING id`,
        [`prefill-${tag}.xlsm`, randomUUID()],
      );
      batchId = batch.rows[0]!.id;
      // One line the stock master knows (by model code), one it cannot place.
      await pool.query(
        `INSERT INTO revenue_lines (batch_id, source_row, job_type, description, inv_del_no, order_date, year, month_no,
                                    customer, cust_code, sales_person, sales_channel, qty, revenue, pricing)
         VALUES ($1, 5, 'CSIDI', 'Fridge', $2, '2031-06-10', 2031, 6, $3, $4, $5, 'JDI', 2, 150, $6::jsonb),
                ($1, 6, 'CSIDI', 'Unknown gadget', $2, '2031-06-10', 2031, 6, $3, $4, $5, 'JDI', 1, 40, '{}'::jsonb)`,
        [batchId, note, branchName, custCode, salesmanName, JSON.stringify({ erpModels: fridge })],
      );

      const jobs = createDiJobService(pool);
      const prefill = await jobs.prefillFromWorkbook({ invoice: ` ${note.toLowerCase()} ` });
      assert.equal(prefill.invoice, note);
      assert.equal(prefill.serviceDate, '2031-06-10');
      assert.equal(prefill.custCode, custCode);
      assert.deepEqual(prefill.salesmen, [salesmanName]);
      assert.equal(prefill.workbookTotal, 190);
      assert.equal(prefill.lines.length, 2);
      assert.equal(prefill.lines[0]!.item?.itemCode, fridge);
      assert.equal(prefill.lines[0]!.qty, 2);
      assert.equal(prefill.lines[1]!.item, null);
      assert.deepEqual(prefill.existing, []);

      // The user reviews and saves the pre-filled job, then completes it.
      const saved = await jobs.create(
        {
          serviceDate: prefill.serviceDate!,
          custCode: prefill.custCode!,
          region: 'Dubai',
          deliveryNoteRef: prefill.invoice,
          lines: [{ itemCode: fridge, qty: prefill.lines[0]!.qty, type: 'CSIDI' }],
        },
        profileId,
      );
      const completed = (await jobs.complete(saved.job.id, profileId)).job;

      // Once the note carries a job, the lookup says so (the screen then refuses a second job).
      const again = await jobs.prefillFromWorkbook({ invoice: note });
      assert.equal(again.existing.length, 1);
      assert.equal(again.existing[0]!.reference, saved.job.reference);

      // The portal job pairs with its Excel line by the note it was given.
      const result = await jobs.compare({ month: '2031-06' });
      const row = result.rows.find((r) => r.key.toUpperCase() === note);
      assert.ok(row);
      assert.equal(row.jobs[0]!.reference, saved.job.reference);
      assert.equal(row.portal?.CSIDI.qty, 2);
      assert.ok(completed.totalCsidi > 0);

      await assert.rejects(jobs.prefillFromWorkbook({ invoice: `NOPE-${tag}` }), /no Delivery/);
      await assert.rejects(jobs.prefillFromWorkbook({}));
    } finally {
      if (batchId) await pool.query(`DELETE FROM revenue_import_batches WHERE id = $1`, [batchId]);
      await pool.query(`DELETE FROM di_jobs WHERE customer_name = $1`, [branchName]);
      await pool.query(`DELETE FROM b2b_branches WHERE cust_code = $1`, [custCode]);
      await pool.query(`DELETE FROM salesmen WHERE name = $1`, [salesmanName]);
      await pool.query(`DELETE FROM stock_master WHERE item_code = $1`, [fridge]);
      await pool.end();
    }
  },
);
