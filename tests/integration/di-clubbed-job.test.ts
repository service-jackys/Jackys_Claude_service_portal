import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { splitTripCharge } from '../../apps/api/src/dandi-jobs/jobs-service.js';
import { createDbPool } from '../../packages/db/src/client.js';
import { migrate } from '../../packages/db/src/migrate.js';

const databaseUrl = process.env.DATABASE_URL;

test('a clubbed trip charge is split equally, the last salesman takes the remainder', () => {
  const lines = [
    { type: 'CSIDI', salesman: 'Basith', transport: 100 },
    { type: 'CSIDI', salesman: 'Sanu', transport: 0 },
    { type: 'CSIDI', salesman: 'Jay', transport: 0 },
  ] as { type: string; salesman: string; transport: number; tripShare?: number | null }[];
  splitTripCharge(lines);
  const shares = lines.map((l) => l.tripShare);
  assert.deepEqual(shares, [33.33, 33.34, 33.33]); // Basith, Sanu (last by name), Jay
  assert.equal(
    Math.round(shares.reduce((n, v) => n + (v ?? 0), 0) * 100) / 100,
    100,
    'the shares add up to the one charge',
  );
});

test('Delivery only: the charge on the note is split; no charge, no share', () => {
  const lines = [
    { type: 'CSIDO', salesman: 'A', charge: 60 },
    { type: 'CSIDO', salesman: 'B', charge: 0 },
  ] as { type: string; salesman: string; charge: number; tripShare?: number | null }[];
  splitTripCharge(lines);
  assert.deepEqual(
    lines.map((l) => l.tripShare),
    [30, 30],
  );
  const none = [
    { type: 'CSIII', salesman: 'A' },
    { type: 'CSIII', salesman: 'B' },
  ] as {
    type: string;
    salesman: string;
    tripShare?: number | null;
  }[];
  splitTripCharge(none);
  assert.deepEqual(
    none.map((l) => l.tripShare ?? null),
    [null, null],
  );
});

test(
  'each salesman of a clubbed job has his own trip in his own day under the 2-trip cap',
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
    const suffix = randomUUID().slice(0, 6).toUpperCase();
    const day = '2031-03-04';
    const jobs: string[] = [];
    try {
      const seq = Number.parseInt(suffix, 16) % 90000;
      const ref = (n: number) => `DIJ-2031-${String(seq + n).padStart(5, '0')}`;
      const job = async (n: number, clubbed: boolean, salesman: string | null, note: string) =>
        (
          await pool.query<{ id: string }>(
            `INSERT INTO di_jobs (reference, service_date, status, salesman, clubbed, delivery_note_ref, region)
             VALUES ($1, $2, 'Completed', $3, $4, $5, 'Dubai') RETURNING id`,
            [ref(n), day, salesman, clubbed, note],
          )
        ).rows[0]!.id;
      const line = async (
        jobId: string,
        no: number,
        o: { salesman?: string; transport?: number; share?: number; revenue: number },
      ) =>
        (
          await pool.query<{ id: string }>(
            `INSERT INTO di_job_lines (job_id, line_no, item_code, qty, txn_type, salesman, transport, trip_share, revenue)
             VALUES ($1, $2, 'X', 1, 'CSIDI', $3, $4, $5, $6) RETURNING id`,
            [jobId, no, o.salesman ?? null, o.transport ?? 0, o.share ?? null, o.revenue],
          )
        ).rows[0]!.id;

      const sx = `Sx ${suffix}`;
      const sy = `Sy ${suffix}`;
      // Sx already has two normal notes this day: 300 and 200. Sy has none.
      const n1 = await job(1, false, sx, `N1-${suffix}`);
      await line(n1, 1, { transport: 300, revenue: 300 });
      const n2 = await job(2, false, sx, `N2-${suffix}`);
      await line(n2, 1, { transport: 200, revenue: 200 });
      // The clubbed note: charge 100 split 50 / 50 between Sx and Sy.
      const c = await job(3, true, sx, `N3-${suffix}`);
      const carrier = await line(c, 1, { salesman: sx, transport: 100, share: 50, revenue: 100 });
      await line(c, 2, { salesman: sy, transport: 0, share: 50, revenue: 0 });
      jobs.push(n1, n2, c);

      const trips = await pool.query<{
        salesman: string;
        trip_charge: string;
        trip_rank: number;
        max_trips: number;
      }>(
        `SELECT salesman, trip_charge, trip_rank, max_trips FROM di_job_trip_cap
          WHERE job_id = $1 ORDER BY salesman`,
        [c],
      );
      assert.equal(trips.rows.length, 2, 'one trip per salesman');
      const mine = Object.fromEntries(trips.rows.map((r) => [r.salesman, r]));
      assert.equal(Number(mine[sx]!.trip_charge), 50);
      assert.equal(Number(mine[sx]!.trip_rank), 3, 'third trip for Sx: free');
      assert.equal(Number(mine[sy]!.trip_rank), 1, 'first trip for Sy: charged');

      const eff = (
        await pool.query<{ effective_revenue: string; removed_amount: string }>(
          `SELECT effective_revenue, removed_amount FROM di_line_effective WHERE line_id = $1`,
          [carrier],
        )
      ).rows[0]!;
      assert.equal(Number(eff.removed_amount), 50, "only Sx's half is left uncharged");
      assert.equal(Number(eff.effective_revenue), 50);
    } finally {
      if (jobs.length) {
        await pool.query('DELETE FROM di_job_lines WHERE job_id = ANY($1::bigint[])', [jobs]);
        await pool.query('DELETE FROM di_jobs WHERE id = ANY($1::bigint[])', [jobs]);
      }
      await pool.end();
    }
  },
);
