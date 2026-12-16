import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createQuotationService } from '../../apps/api/src/quotations/service.js';
import { createServiceJobCardService } from '../../apps/api/src/job-cards/service.js';
import { createReportService } from '../../apps/api/src/reports/service.js';
import { getDashboardBoard } from '../../packages/db/src/dashboard-board.js';
import { createDbPool } from '../../packages/db/src/client.js';
import { migrate } from '../../packages/db/src/migrate.js';

const databaseUrl = process.env.DATABASE_URL;

test(
  'dashboard TAT: working days in WIP, On hold list, migrated jobs left out of the average',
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
    const suffix = randomUUID().slice(0, 8);
    const quotations = createQuotationService(pool);
    const jobs = createServiceJobCardService(pool);
    try {
      const profile = await pool.query<{ id: string }>(
        `INSERT INTO profiles (email, display_name) VALUES ($1, 'Latif') RETURNING id`,
        [`tat-dash-${suffix}@example.test`],
      );
      const profileId = profile.rows[0].id;
      // Every day counts, so the expected numbers do not depend on the weekday the test runs.
      const original = await jobs.tat.settings();
      await jobs.tat.saveSettings({ ...original, daysOff: [], holidays: [] }, profileId);
      try {
        const make = async (tag: string, daysAgo: number) => {
          const quotation = await quotations.create(
            {
              customerName: `TATD ${tag}`,
              erpStatus: 'Pending invoice',
              quotationStatus: 'Approved',
            },
            profileId,
            `tatd-q-${tag}`,
          );
          const job = await jobs.createFromQuotation(
            quotation.id,
            { mainGroup: 'MDA' },
            profileId,
            `tatd-j-${tag}`,
          );
          await pool.query(
            `UPDATE service_job_cards SET created_at = now() - make_interval(days => $2) WHERE id = $1`,
            [job.id, daysAgo],
          );
          return job;
        };
        // The history is written by hand so the dates are exact. Statuses go Customer approval
        // pending > WIP > (Spare pending), as they do for a job opened from a quotation.
        const setHistory = async (
          id: string,
          finalStatus: string,
          changes: [string | null, string, number][],
        ) => {
          await pool.query(`DELETE FROM service_job_card_status_history WHERE job_card_id = $1`, [
            id,
          ]);
          for (const [from, to, daysAgo] of changes) {
            await pool.query(
              `INSERT INTO service_job_card_status_history (job_card_id, from_status, to_status, changed_at)
               VALUES ($1, $2, $3, now() - make_interval(days => $4))`,
              [id, from, to, daysAgo],
            );
          }
          await pool.query(`UPDATE service_job_cards SET job_final_status = $2 WHERE id = $1`, [
            id,
            finalStatus,
          ]);
        };
        const late = await make(`${suffix}a`, 8); // WIP for 8 days: red
        await setHistory(late.id, 'WIP', [['Customer approval pending', 'WIP', 8]]);
        const held = await make(`${suffix}b`, 10);
        await setHistory(held.id, 'Spare pending', [
          ['Customer approval pending', 'WIP', 10],
          ['WIP', 'Spare pending', 4],
        ]);
        await pool.query(
          `UPDATE service_job_cards SET status_remark = 'Burner set ordered' WHERE id = $1`,
          [held.id],
        );
        const fast = await make(`${suffix}c`, 4);
        await setHistory(fast.id, 'Repair Completed', [['Customer approval pending', 'WIP', 4]]);
        const old = await make(`${suffix}d`, 40);
        await setHistory(old.id, 'Repair Completed', [['Customer approval pending', 'WIP', 40]]);
        await pool.query(
          `UPDATE service_job_cards SET status='Completed', finalized_at = now() - interval '2 days',
                  finalized_by = $2 WHERE id = ANY($1::bigint[])`,
          [[fast.id, old.id], profileId],
        );
        await pool.query(`UPDATE service_job_cards SET migrated = true WHERE id = $1`, [old.id]);
        // A job opened from a quotation sits in Customer approval pending from the start: all hold.
        const waiting = await make(`${suffix}e`, 6);

        const client = await pool.connect();
        let board;
        try {
          board = await getDashboardBoard(client);
        } finally {
          client.release();
        }
        const row = board.tat.holdList.find((r) => r.id === held.id);
        assert.ok(row, 'the held job is on the On hold list');
        assert.equal(row.waitingFor, 'Spare pending');
        assert.equal(row.holdDays, 4);
        const waitingRow = board.tat.holdList.find((r) => r.id === waiting.id);
        assert.equal(waitingRow?.holdDays, 6);
        assert.equal(waitingRow?.waitingFor, 'Customer approval pending');
        assert.equal(row.over, false);
        assert.equal(row.lastRemark, 'Burner set ordered');
        assert.ok(board.tat.late >= 1);
        const cardOf = (id: string) =>
          board.columns.flatMap((c) => c.cards).find((c) => c.id === id);
        assert.equal(cardOf(late.id)?.ageDays, 8);
        assert.equal(cardOf(late.id)?.tat, 'late');
        assert.equal(cardOf(held.id)?.clock, 'hold');
        assert.equal(cardOf(held.id)?.ageDays, 4);
        assert.equal(board.tat.holdList.find((r) => r.id === held.id)?.over, false);
        assert.equal(cardOf(fast.id)?.ageDays, 2);
        assert.equal(cardOf(old.id)?.migrated, true);
        // The migrated job (38 days) is not in the average and is counted as left out.
        assert.ok(board.tat.average.migratedLeftOut >= 1);
        assert.ok(board.tat.average.days !== null && board.tat.average.days < 20);
        assert.ok(board.tat.stages.hold.total >= 1);
        assert.ok(board.tat.stages.jobs.red >= 1);
        // The Excel report uses the same engine and carries the new columns.
        const report = await createReportService(pool).preview(
          'service-job-card',
          { pageSize: '200' },
          ['*'],
        );
        const labels = report.columns.map((c) => c.label);
        const tatCol = labels.indexOf('TAT (days)');
        const holdCol = labels.indexOf('Days on hold');
        const migCol = labels.indexOf('Migrated');
        assert.ok(tatCol >= 0 && holdCol >= 0 && migCol >= 0);
        const refCol = labels.indexOf('Number');
        const heldRef = (
          await pool.query(`SELECT job_card_reference FROM service_job_cards WHERE id = $1`, [
            held.id,
          ])
        ).rows[0]?.job_card_reference;
        const heldRow = report.rows.find((r) => r[refCol] === heldRef);
        assert.ok(heldRow, 'held job is in the report');
        assert.equal(heldRow[holdCol], 4);
        assert.equal(heldRow[migCol], 'No');
      } finally {
        await jobs.tat.saveSettings(original, profileId);
      }
    } finally {
      await pool.end();
    }
  },
);
