import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createAppointmentService } from '../../apps/api/src/appointments/service.js';
import { createServiceJobCardService } from '../../apps/api/src/job-cards/service.js';
import { createQuotationService } from '../../apps/api/src/quotations/service.js';
import { createDbPool } from '../../packages/db/src/client.js';
import { migrate } from '../../packages/db/src/migrate.js';

const databaseUrl = process.env.DATABASE_URL;

function dayOffset(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

test(
  'Job card and quotation link: one quotation per Out Warranty job, In Warranty change, walk-in follow-up',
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
    const appointments = createAppointmentService(pool);
    const jobs = createServiceJobCardService(pool);
    const quotations = createQuotationService(pool);
    let nextDay = 160;
    let profileId = '';

    async function makeJob(jobWarranty: 'In Warranty' | 'Out Warranty') {
      const appointment = await appointments.create(
        {
          customerType: 'B2C',
          customerName: `Link customer ${suffix}`,
          contactNumber: '0500000801',
          faultDescription: 'Link test',
          appointmentDate: dayOffset(nextDay++),
          jobWarranty,
          salesman: 'Billing Salesman',
        },
        profileId,
        `lk-appt-${randomUUID()}`,
      );
      await appointments.changeStatus(
        appointment.id,
        { status: 'In Progress' },
        profileId,
        `lk-p-${randomUUID()}`,
      );
      await appointments.changeStatus(
        appointment.id,
        { status: 'Completed', reason: 'Visit done' },
        profileId,
        `lk-c-${randomUUID()}`,
      );
      return jobs.create(
        appointment.id,
        { mainGroup: 'MDA', modelNo: `ZZ-LK-${suffix}`, warrantyStatus: jobWarranty },
        profileId,
        `lk-job-${randomUUID()}`,
      );
    }
    const makeQuotation = (tag: string) =>
      quotations.create(
        {
          customerName: `Link ${tag} ${suffix}`,
          erpStatus: 'Pending invoice',
          warrantyStatus: 'Out Warranty',
        },
        profileId,
        `lk-q-${randomUUID()}`,
      );

    try {
      const profile = await pool.query<{ id: string }>(
        `INSERT INTO profiles (email, display_name) VALUES ($1, 'Link tester') RETURNING id`,
        [`link-${suffix}@example.test`],
      );
      profileId = profile.rows[0].id;

      // 1. An Out Warranty job links to one quotation; the list shows the link and its status.
      const out = await makeJob('Out Warranty');
      const q1 = await makeQuotation('one');
      const linked = await jobs.linkQuotation(out.id, q1.id, profileId);
      assert.equal(linked.quotationReference, q1.quotationReference);
      const listed = await jobs.list({ search: out.jobCardReference, page: '1', pageSize: '5' });
      const row = listed.items.find((r) => r.id === out.id)!;
      assert.equal(row.linkedQuotationReference, q1.quotationReference);
      assert.equal(row.linkedQuotationStatus, 'Pending');

      // 2. One quotation per job and one job per quotation.
      const q2 = await makeQuotation('two');
      await assert.rejects(
        () => jobs.linkQuotation(out.id, q2.id, profileId),
        /already has a quotation/,
      );
      const out2 = await makeJob('Out Warranty');
      await assert.rejects(
        () => jobs.linkQuotation(out2.id, q1.id, profileId),
        /already has a job card/,
      );

      // 3. An In Warranty job cannot take a quotation until it is changed to Out Warranty.
      const inw = await makeJob('In Warranty');
      assert.equal(inw.warrantyStatus, 'In Warranty');
      await assert.rejects(() => jobs.linkQuotation(inw.id, q2.id, profileId), /not Out Warranty/);
      const changed = await jobs.changeToOutWarrantyForQuotation(inw.id, profileId);
      assert.equal(changed.warrantyStatus, 'Out Warranty');
      assert.equal(
        changed.serviceCharge,
        out.serviceCharge,
        'the charge is the Rate card charge of an Out Warranty job of the same type',
      );
      const audit = await pool.query(
        `SELECT 1 FROM audit_events WHERE action = 'job_card.warranty_changed_for_quotation' AND target_id = $1`,
        [inw.id],
      );
      assert.equal(audit.rows.length, 1, 'the change is audited');
      await jobs.linkQuotation(inw.id, q2.id, profileId);

      // 4. A job created from a quotation is already linked to one.
      const q3 = await quotations.create(
        {
          customerName: `Link three ${suffix}`,
          erpStatus: 'Pending invoice',
          warrantyStatus: 'Out Warranty',
          quotationStatus: 'Approved',
        },
        profileId,
        `lk-q3-${randomUUID()}`,
      );
      const fromQuotation = await jobs.createFromQuotation(
        q3.id,
        { mainGroup: 'MDA' },
        profileId,
        `lk-fq-${randomUUID()}`,
      );
      await assert.rejects(
        () => jobs.linkQuotation(fromQuotation.id, q2.id, profileId),
        /already linked|already has/,
      );

      // 5. Status remark works on any job; the customer contacted date is for walk-in jobs only.
      const remark = await jobs.saveFollowUp(
        out.id,
        { statusRemark: 'Waiting for school PO' },
        profileId,
      );
      assert.equal(remark?.statusRemark, 'Waiting for school PO');
      await assert.rejects(
        () => jobs.saveFollowUp(out.id, { customerContactedOn: dayOffset(0) }, profileId),
        /walk-in jobs only/,
      );

      // 6. A walk-in job that is Repair Completed and not Delivered shows days waiting; contacted date saves.
      const visit = await jobs.createWalkInVisit(
        {
          customerType: 'B2C',
          customerName: `Walk-in ${suffix}`,
          customerContact: '0501234999',
          requestKey: `lk-visit-${suffix}`,
          lines: [
            {
              modelNo: `ZZ-WK-${suffix}`,
              mainGroup: 'MDA',
              brand: 'VENUS',
              warrantyStatus: 'Out Warranty',
              complaint: 'No power',
              quantity: 1,
              units: [{ serialNo: `SN-LK-${suffix}` }],
            },
          ],
        },
        profileId,
      );
      const walkIn =
        visit.jobCards[0] ?? (visit as unknown as { cards: { id: string }[] }).cards?.[0];
      assert.ok(walkIn, 'walk-in job created');
      let w = (await jobs.detail(walkIn.id)).jobCard;
      assert.equal(
        w.collectionDays,
        null,
        'not waiting for collection until the repair is completed',
      );
      await pool.query(
        `UPDATE service_job_cards SET job_final_status = 'Repair Completed' WHERE id = $1`,
        [walkIn.id],
      );
      await pool.query(
        `UPDATE service_job_cards SET repair_completed_at = now() - interval '3 days 2 hours' WHERE id = $1`,
        [walkIn.id],
      );
      w = (await jobs.detail(walkIn.id)).jobCard;
      assert.equal(w.collectionDays, 3);
      const waiting = await jobs.list({
        status: 'Waiting for collection',
        page: '1',
        pageSize: '100',
      });
      assert.ok(waiting.items.some((r) => r.id === walkIn.id));
      assert.ok(!waiting.items.some((r) => r.id === out.id), 'scheduled jobs never show it');
      const contacted = await jobs.saveFollowUp(
        walkIn.id,
        { customerContactedOn: dayOffset(-1) },
        profileId,
      );
      assert.equal(contacted?.customerContactedOn, dayOffset(-1));
      assert.equal(contacted?.customerContactedBy, 'Link tester');
      // A scheduled job that is Repair Completed has no collection days.
      await pool.query(
        `UPDATE service_job_cards SET job_final_status = 'Repair Completed' WHERE id = $1`,
        [out.id],
      );
      assert.equal((await jobs.detail(out.id)).jobCard.collectionDays, null);
    } finally {
      await pool.end();
    }
  },
);
