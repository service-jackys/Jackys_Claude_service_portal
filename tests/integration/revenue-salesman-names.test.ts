import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createDbPool } from '../../packages/db/src/client.js';
import { migrate } from '../../packages/db/src/migrate.js';
import { createImportBatch } from '../../packages/db/src/revenue-dashboard.js';
import { remapRevenueSalesmen } from '../../packages/db/src/revenue-salesmen.js';

const databaseUrl = process.env.DATABASE_URL;

test(
  'workbook salesman spellings become the portal name and amounts stay the same',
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
    const client = await pool.connect();
    const tag = randomUUID().slice(0, 8).toUpperCase();
    const master = `ZSAN${tag}`;
    const spelled = `${master} 0502011675`;
    let batchId: string | undefined;
    let profileId: string | undefined;
    try {
      const profile = await pool.query<{ id: string }>(
        `INSERT INTO profiles (email, display_name) VALUES ($1, 'Salesman names') RETURNING id`,
        [`salesman-names-${randomUUID()}@example.test`],
      );
      profileId = profile.rows[0].id;
      const salesman = await pool.query<{ id: string }>(
        `INSERT INTO salesmen (name) VALUES ($1) RETURNING id`,
        [master],
      );
      await pool.query(`INSERT INTO salesman_aliases (alias, salesman_id) VALUES ($1, $2)`, [
        spelled,
        salesman.rows[0].id,
      ]);
      const batch = await createImportBatch(client as never, {
        kind: 'revenue',
        fileName: 'salesman-names.xlsx',
        fileSha256: randomUUID(),
        rowCount: 0,
        totalAmount: 0,
        summary: { rates: {}, pricingRules: null },
        uploadedBy: profileId,
      });
      batchId = String(batch.id);
      await pool.query(
        `INSERT INTO revenue_lines (batch_id, job_type, sales_person, revenue)
         VALUES ($1, 'CSIDI', $2, 120.5), ($1, 'CSIDI', $3, 80), ($1, 'CSIDI', 'SOMEONE ELSE', 10)`,
        [batchId, spelled, master.toLowerCase()],
      );
      await pool.query(
        `INSERT INTO workbook_sheet_rows (batch_id, sheet, row_no, data)
         VALUES ($1, 'CSIDI', 1, $2::jsonb), ($1, 'Net Sale Current', 1, $3::jsonb)`,
        [
          batchId,
          JSON.stringify({ Salesman: spelled, Amount: 5 }),
          JSON.stringify({ 'Sm Name': spelled }),
        ],
      );

      const changed = await remapRevenueSalesmen(client as never, batchId);
      assert.equal(changed, 4, 'two revenue lines and two sheet rows changed');

      const lines = await pool.query(
        `SELECT sales_person, sum(revenue)::float AS total FROM revenue_lines
          WHERE batch_id = $1 GROUP BY sales_person ORDER BY sales_person`,
        [batchId],
      );
      assert.deepEqual(
        lines.rows.map((r) => [r.sales_person, r.total]),
        [
          ['SOMEONE ELSE', 10],
          [master, 200.5],
        ],
      );
      const rows = await pool.query(
        `SELECT data FROM workbook_sheet_rows WHERE batch_id = $1 ORDER BY sheet`,
        [batchId],
      );
      assert.equal(rows.rows[0].data.Salesman, master);
      assert.equal(rows.rows[0].data.Amount, 5);
      assert.equal(rows.rows[1].data['Sm Name'], master);
      assert.equal(
        await remapRevenueSalesmen(client as never, batchId),
        0,
        'nothing left to change',
      );
    } finally {
      if (batchId) await pool.query('DELETE FROM revenue_import_batches WHERE id = $1', [batchId]);
      await pool.query('DELETE FROM salesmen WHERE name = $1', [master]);
      if (profileId) await pool.query('DELETE FROM profiles WHERE id = $1', [profileId]);
      client.release();
      await pool.end();
    }
  },
);
