import assert from 'node:assert/strict';
import test from 'node:test';
import { createDbPool } from '../../packages/db/src/client.js';
import { listServiceJobCards } from '../../packages/db/src/job-cards.js';
import { migrate } from '../../packages/db/src/migrate.js';

const databaseUrl = process.env.DATABASE_URL;

test(
  'the TAT filter lists only running jobs older than the chosen hours',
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
    const base = Math.floor(Math.random() * 90000) + 10000;
    const names = ['NEW', 'D4', 'D6', 'D9', 'OLDDONE', 'OLDDELIV'];
    const ref = (name: string) => `WJC-2096-${base + names.indexOf(name)}`;
    try {
      const rows: [string, string, string, string, number][] = [
        // reference, status, job status, final status (or ''), hours old
        [ref('NEW'), 'Open', 'WIP', '', 10],
        [ref('D4'), 'Open', 'WIP', '', 100],
        [ref('D6'), 'Open', 'Spare pending', '', 150],
        [ref('D9'), 'Open', 'WIP', '', 220],
        [ref('OLDDONE'), 'Open', 'Repair Completed', '', 400],
        [ref('OLDDELIV'), 'Open', 'WIP', 'Delivered', 400],
      ];
      for (const [reference, status, jobStatus, finalStatus, hours] of rows) {
        await client.query(
          `INSERT INTO service_job_cards (job_card_reference, source_type, status, job_final_status, final_status, created_at)
           VALUES ($1, 'Walk-in', $2, $3, NULLIF($4, ''), now() - make_interval(hours => $5::int))`,
          [reference, status, jobStatus, finalStatus, hours],
        );
      }
      const mine = new Map(names.map((name) => [ref(name), name]));
      const only = async (tatOverHours?: number) =>
        (await listServiceJobCards(client, { tatOverHours, page: 1, pageSize: 1000 })).items
          .filter((row) => mine.has(row.jobCardReference))
          .map((row) => mine.get(row.jobCardReference))
          .sort();
      assert.deepEqual(await only(), ['D4', 'D6', 'D9', 'NEW', 'OLDDELIV', 'OLDDONE']);
      assert.deepEqual(await only(72), ['D4', 'D6', 'D9']);
      assert.deepEqual(await only(120), ['D6', 'D9']);
      assert.deepEqual(await only(168), ['D9']);
    } finally {
      await client.query(`DELETE FROM service_job_cards WHERE job_card_reference = ANY($1)`, [
        names.map(ref),
      ]);
      client.release();
      await pool.end();
    }
  },
);
