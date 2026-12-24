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
  'leaving a pending status asks for a date and a remark, and keeps them as TAT history',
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
        [`tat-exit-${suffix}@example.test`],
      );
      const profileId = profile.rows[0].id;
      const quotation = await quotations.create(
        {
          customerName: `TAT ${suffix}`,
          erpStatus: 'Pending invoice',
          quotationStatus: 'Approved',
        },
        profileId,
        `tat-q-${suffix}`,
      );
      const job = await jobs.createFromQuotation(
        quotation.id,
        { mainGroup: 'MDA' },
        profileId,
        `tat-j-${suffix}`,
      );
      // The job waits for approval; send it to Spare pending (a pause) and then try to leave it.
      await jobs.updateContent(job.id, { jobFinalStatus: 'Spare pending' }, profileId);

      await assert.rejects(
        jobs.updateContent(job.id, { jobFinalStatus: 'WIP' }, profileId),
        /Enter the date and a remark/,
      );
      await assert.rejects(
        jobs.updateContent(
          job.id,
          { jobFinalStatus: 'WIP', pendingExit: { date: '2020-01-01', remark: 'too early' } },
          profileId,
        ),
        /The date must be between/,
      );
      await assert.rejects(
        jobs.updateContent(
          job.id,
          { jobFinalStatus: 'WIP', pendingExit: { date: '2999-01-01', remark: 'future' } },
          profileId,
        ),
        /The date must be between/,
      );

      await jobs.updateContent(
        job.id,
        {
          serviceRendered: 'Checked the burner.',
          jobFinalStatus: 'WIP',
          pendingExit: { date: today(), remark: 'Burner set fitted' },
        },
        profileId,
      );
      const after = await jobs.detail(job.id);
      assert.equal(after.jobCard.jobFinalStatus, 'WIP');
      assert.match(after.jobCard.serviceRendered ?? '', /^Checked the burner\./);
      assert.match(
        after.jobCard.serviceRendered ?? '',
        /Spare received \d{2}\/\d{2}\/\d{4}: Burner set fitted \(Latif,/,
      );
      const events = await pool.query(
        'SELECT from_status, to_status, remark, event_date::text AS d, paused_on::text AS p FROM service_job_card_tat_events WHERE job_card_id = $1',
        [job.id],
      );
      assert.equal(events.rows.length, 1);
      assert.equal(events.rows[0].from_status, 'Spare pending');
      assert.equal(events.rows[0].to_status, 'WIP');
      assert.equal(events.rows[0].d, today());

      // Moving between the two pending statuses keeps the pause and asks nothing.
      await jobs.updateContent(job.id, { jobFinalStatus: 'Spare pending' }, profileId);
      await jobs.updateContent(job.id, { jobFinalStatus: 'Customer approval pending' }, profileId);
    } finally {
      await pool.end();
    }
  },
);

test(
  'rescheduling an appointment keeps the earlier visit date',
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
    const suffix = randomUUID().slice(0, 8);
    try {
      const { updateAppointmentSchedule } = await import('../../packages/db/src/appointments.js');
      const profile = await client.query<{ id: string }>(
        `INSERT INTO profiles (email, display_name) VALUES ($1, 'Sched') RETURNING id`,
        [`tat-sched-${suffix}@example.test`],
      );
      const appointment = await client.query<{ id: string }>(
        `SELECT id FROM appointments ORDER BY id DESC LIMIT 1`,
      );
      if (!appointment.rows[0]) {
        context.skip('No appointment to reschedule in this database');
        return;
      }
      const id = appointment.rows[0].id;
      const current = await client.query<{ d: string }>(
        'SELECT appointment_date::text AS d FROM appointments WHERE id = $1',
        [id],
      );
      const next = current.rows[0].d === '2026-12-20' ? '2026-12-21' : '2026-12-20';
      await updateAppointmentSchedule(client, id, next, profile.rows[0].id);
      const log = await client.query(
        'SELECT previous_date::text AS prev, new_date::text AS next FROM appointment_visit_dates WHERE appointment_id = $1 ORDER BY id DESC LIMIT 1',
        [id],
      );
      assert.equal(log.rows[0].prev, current.rows[0].d);
      assert.equal(log.rows[0].next, next);
      await updateAppointmentSchedule(client, id, current.rows[0].d, profile.rows[0].id);
    } finally {
      client.release();
      await pool.end();
    }
  },
);
