import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createQuotationService } from '../../apps/api/src/quotations/service.js';
import { createServiceJobCardService } from '../../apps/api/src/job-cards/service.js';
import { createDbPool } from '../../packages/db/src/client.js';
import { migrate } from '../../packages/db/src/migrate.js';

const databaseUrl = process.env.DATABASE_URL;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date());

test(
  'TAT admin: settings, mark and undo migrated jobs, typed-date audit',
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
        [`tat-admin-${suffix}@example.test`],
      );
      const profileId = profile.rows[0].id;

      // Settings: defaults, then a change, then validation of amber >= green.
      const first = await jobs.tat.settings();
      assert.equal(first.jobGreen, 3);
      assert.deepEqual(first.daysOff, [0]);
      const saved = await jobs.tat.saveSettings(
        {
          appointmentGreen: 3,
          jobGreen: 3,
          jobAmber: 5,
          holdGreen: 5,
          backdateFlagDays: 3,
          daysOff: [0],
          holidays: [{ name: 'Test day', from: '2027-03-01', to: '2027-03-02' }],
        },
        profileId,
      );
      assert.equal(
        saved.holidays.some((h: { name: string }) => h.name === 'Test day'),
        true,
      );
      await assert.rejects(
        jobs.tat.saveSettings(
          {
            appointmentGreen: 3,
            jobGreen: 6,
            jobAmber: 4,
            holdGreen: 5,
            backdateFlagDays: 3,
            daysOff: [0],
            holidays: [],
          },
          profileId,
        ),
      );

      // Two completed jobs finalised on one day: mark, preview and undo.
      const makeJob = async (tag: string) => {
        const quotation = await quotations.create(
          {
            customerName: `TATA ${tag}`,
            erpStatus: 'Pending invoice',
            quotationStatus: 'Approved',
          },
          profileId,
          `tata-q-${tag}`,
        );
        return jobs.createFromQuotation(
          quotation.id,
          { mainGroup: 'MDA' },
          profileId,
          `tata-j-${tag}`,
        );
      };
      const a = await makeJob(`${suffix}a`);
      const b = await makeJob(`${suffix}b`);
      await pool.query(
        `UPDATE service_job_cards SET status='Completed', finalized_at = now() - interval '2 days', finalized_by = $2 WHERE id = ANY($1::bigint[])`,
        [[a.id, b.id], profileId],
      );
      const day = (
        await pool.query<{ d: string }>(
          `SELECT (finalized_at AT TIME ZONE 'Asia/Dubai')::date::text AS d FROM service_job_cards WHERE id = $1`,
          [a.id],
        )
      ).rows[0].d;

      const preview = await jobs.tat.migratedPreview({ selections: [{ finalisedOn: day }] });
      assert.ok(preview.count >= 2);
      const applied = await jobs.tat.migratedApply(
        { selections: [{ finalisedOn: day }] },
        profileId,
      );
      assert.ok(applied.changed >= 2);
      const marked = await pool.query(`SELECT migrated FROM service_job_cards WHERE id = $1`, [
        a.id,
      ]);
      assert.equal(marked.rows[0].migrated, true);
      const again = await jobs.tat.migratedApply({ selections: [{ finalisedOn: day }] }, profileId);
      assert.equal(again.changed, 0);
      const undone = await jobs.tat.migratedApply(
        { selections: [{ finalisedOn: day }] },
        profileId,
        true,
      );
      assert.ok(undone.changed >= 2);
      const unmarked = await pool.query(`SELECT migrated FROM service_job_cards WHERE id = $1`, [
        b.id,
      ]);
      assert.equal(unmarked.rows[0].migrated, false);
      await assert.rejects(jobs.tat.migratedPreview({ selections: [] }));

      // Audit: a date typed 4 days back is listed; today's is not.
      const c = await makeJob(`${suffix}c`);
      await jobs.updateContent(c.id, { jobFinalStatus: 'Spare pending' }, profileId);
      await pool.query(
        `UPDATE service_job_card_status_history SET changed_at = now() - interval '10 days' WHERE job_card_id = $1`,
        [c.id],
      );
      const back = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(
        new Date(Date.now() - 4 * 86400000),
      );
      await jobs.updateContent(
        c.id,
        { jobFinalStatus: 'WIP', pendingExit: { date: back, remark: 'Spare came last week' } },
        profileId,
      );
      const audit = await jobs.tat.audit();
      const mine = audit.entries.filter(
        (e: { jobCard: string }) => e.jobCard === c.jobCardReference,
      );
      assert.equal(mine.length, 1);
      assert.equal(mine[0].daysBack, 4);
      assert.notEqual(today(), back);
    } finally {
      await pool.end();
    }
  },
);
