import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createInvoiceService } from '../../apps/api/src/invoices/service.js';
import { createAppointmentService } from '../../apps/api/src/appointments/service.js';
import {
  ServiceJobCardError,
  createServiceJobCardService,
} from '../../apps/api/src/job-cards/service.js';
import { createServiceTypeService } from '../../apps/api/src/service-types/service.js';
import { createDbPool } from '../../packages/db/src/client.js';
import { migrate } from '../../packages/db/src/migrate.js';

const databaseUrl = process.env.DATABASE_URL;

function dayOffset(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const blocked = (error: unknown) =>
  error instanceof ServiceJobCardError && error.code === 'billing-blocked';

test(
  'Service types: new model, change and conflict raise reviews; the charge follows the type',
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
    const appointmentService = createAppointmentService(pool);
    const jobCardService = createServiceJobCardService(pool);
    const reviews = createServiceTypeService(pool);
    const appointmentIds: string[] = [];
    const jobCardIds: string[] = [];
    let profileId: string | undefined;
    let nextDay = 80;
    const model = `ZZ-TEST-${randomUUID().slice(0, 8).toUpperCase()}`;

    async function makeCard(overrides: Record<string, unknown> = { mainGroup: 'MDA' }) {
      const appointment = await appointmentService.create(
        {
          customerType: 'B2C',
          customerName: 'Service type customer',
          contactNumber: '0500000701',
          faultDescription: 'Service type integration appointment',
          appointmentDate: dayOffset(nextDay++),
          jobWarranty: 'Out Warranty',
          salesman: 'Billing Salesman',
        },
        profileId!,
        `st-appt-${randomUUID()}`,
      );
      appointmentIds.push(appointment.id);
      await appointmentService.changeStatus(
        appointment.id,
        { status: 'In Progress' },
        profileId!,
        `st-progress-${randomUUID()}`,
      );
      await appointmentService.changeStatus(
        appointment.id,
        { status: 'Completed', reason: 'Visit done' },
        profileId!,
        `st-complete-${randomUUID()}`,
      );
      const card = await jobCardService.create(
        appointment.id,
        overrides,
        profileId!,
        `st-card-${randomUUID()}`,
      );
      jobCardIds.push(card.id);
      return card;
    }

    try {
      const profile = await pool.query<{ id: string }>(
        `INSERT INTO profiles (email, display_name) VALUES ($1, 'Service type tester') RETURNING id`,
        [`st-${randomUUID()}@example.test`],
      );
      profileId = profile.rows[0].id;

      // 1. A model not in the table: the chosen type is saved as unverified and a review is raised.
      const first = await makeCard();
      const saved = await jobCardService.updateContent(
        first.id,
        { modelNo: model, mainGroup: 'TV', serviceType: 'MDA Built-in' },
        profileId,
        `st-1-${randomUUID()}`,
      );
      assert.equal(saved.serviceType, 'MDA Built-in');
      let open = await reviews.list('open');
      const mine = open.requests.filter((r) => r.modelNo === model);
      assert.equal(mine.length, 1);
      assert.equal(mine[0].kind, 'new');
      assert.equal(mine[0].masterStatus, 'unverified');

      // The bell counts it for a reviewer, not for someone without the permission.
      const bell = await reviews.notifications(new Set(['service_types.review']));
      assert.ok(bell.count >= 1);
      assert.ok(bell.items.some((i) => i.detail.includes(model)));
      assert.equal((await reviews.notifications(new Set())).count, 0);

      // 2. A different type on another job for the same unverified model is a conflict; the first stays.
      const second = await makeCard();
      const other = await jobCardService.updateContent(
        second.id,
        { modelNo: model, mainGroup: 'TV', serviceType: 'MDA Standard' },
        profileId,
        `st-2-${randomUUID()}`,
      );
      assert.equal(other.serviceType, 'MDA Standard', 'the job keeps its own type');
      open = await reviews.list('open');
      const conflict = open.requests.find((r) => r.modelNo === model && r.kind === 'conflict');
      assert.ok(conflict, 'a conflict is flagged');
      assert.equal(conflict.masterType, 'MDA Built-in', 'the first entry stays on the model');

      // 3. A job with no choice follows the model on file.
      const third = await makeCard();
      const follow = await jobCardService.updateContent(
        third.id,
        { modelNo: model, mainGroup: 'TV' },
        profileId,
        `st-3-${randomUUID()}`,
      );
      assert.equal(follow.serviceType, 'MDA Built-in');

      // 4. Admin or Service Head verifies the new entry; the conflict is rejected.
      const newRequest = open.requests.find((r) => r.modelNo === model && r.kind === 'new')!;
      const verified = await reviews.resolve(newRequest.id, { action: 'verify' }, profileId);
      assert.equal(verified.status, 'verified');
      await reviews.resolve(
        conflict.id,
        { action: 'reject', note: 'Built-in is right' },
        profileId,
      );
      await assert.rejects(
        () => reviews.resolve(conflict.id, { action: 'reject' }, profileId!),
        /already resolved/,
      );
      const models = await reviews.list('verified');
      assert.equal(models.models.find((m) => m.modelNo === model)?.serviceType, 'MDA Built-in');

      // 5. A verified model changed on one job: that job only, plus a change review.
      const fourth = await makeCard();
      const changed = await jobCardService.updateContent(
        fourth.id,
        { modelNo: model, mainGroup: 'TV', serviceType: 'SDA', serviceTypeReason: 'Small unit' },
        profileId,
        `st-4-${randomUUID()}`,
      );
      assert.equal(changed.serviceType, 'SDA');
      open = await reviews.list('open');
      const change = open.requests.find((r) => r.modelNo === model && r.kind === 'change');
      assert.ok(change);
      assert.equal(change.reason, 'Small unit');
      const afterChange = await makeCard();
      const unaffected = await jobCardService.updateContent(
        afterChange.id,
        { modelNo: model, mainGroup: 'TV' },
        profileId,
        `st-5-${randomUUID()}`,
      );
      assert.equal(unaffected.serviceType, 'MDA Built-in', 'the model row did not change');
      await reviews.resolve(
        change.id,
        { action: 'change', serviceType: 'MDA Standard' },
        profileId,
      );
      const afterVerify = await makeCard();
      const later = await jobCardService.updateContent(
        afterVerify.id,
        { modelNo: model, mainGroup: 'TV' },
        profileId,
        `st-6-${randomUUID()}`,
      );
      assert.equal(later.serviceType, 'MDA Standard', 'later jobs follow the reviewed model');

      // 6b. Default type: an MDA model that keeps the group default raises nothing; a changed type raises a 'change' against the default.
      const defaultModel = `ZZ-DEF-${randomUUID().slice(0, 8).toUpperCase()}`;
      const d1 = await makeCard();
      const keep = await jobCardService.updateContent(
        d1.id,
        { modelNo: defaultModel, mainGroup: 'MDA', serviceType: 'MDA Standard' },
        profileId,
        `st-d1-${randomUUID()}`,
      );
      assert.equal(keep.serviceType, 'MDA Standard');
      open = await reviews.list('open');
      assert.equal(
        open.requests.filter((r) => r.modelNo === defaultModel).length,
        0,
        'default type needs no review',
      );
      assert.equal(
        (await reviews.lookup(defaultModel))?.groupDefault ?? false,
        false,
        'nothing stored yet',
      );
      const d2 = await makeCard();
      const odd = await jobCardService.updateContent(
        d2.id,
        {
          modelNo: defaultModel,
          mainGroup: 'MDA',
          serviceType: 'MDA Built-in',
          serviceTypeReason: 'Built-in unit',
        },
        profileId,
        `st-d2-${randomUUID()}`,
      );
      assert.equal(odd.serviceType, 'MDA Built-in');
      open = await reviews.list('open');
      const defChange = open.requests.find((r) => r.modelNo === defaultModel);
      assert.ok(defChange);
      assert.equal(defChange.kind, 'change');
      assert.equal(defChange.masterType, 'MDA Standard', 'compared with the group default');
      assert.equal((await reviews.lookup(defaultModel))?.groupDefault, true);
      // Each job keeps its own request; approving one closes the others asking for the same type.
      const d3 = await makeCard();
      await jobCardService.updateContent(
        d3.id,
        { modelNo: defaultModel, mainGroup: 'MDA', serviceType: 'MDA Built-in' },
        profileId,
        `st-d3-${randomUUID()}`,
      );
      open = await reviews.list('open');
      assert.equal(open.requests.filter((r) => r.modelNo === defaultModel).length, 2);
      await reviews.resolve(defChange.id, { action: 'verify' }, profileId);
      open = await reviews.list('open');
      assert.equal(open.requests.filter((r) => r.modelNo === defaultModel).length, 0);
      assert.equal((await reviews.lookup(defaultModel))?.serviceType, 'MDA Built-in');

      // 6c. One-time clean-up: old 'new' requests that only used the group default are closed; others stay.
      const oldDefault = `ZZ-OLD-${randomUUID().slice(0, 8).toUpperCase()}`;
      const oldOdd = `ZZ-ODD-${randomUUID().slice(0, 8).toUpperCase()}`;
      for (const [m, g, t] of [
        [oldDefault, 'MDA', 'MDA Standard'],
        [oldOdd, 'MDA', 'MDA Built-in'],
      ] as const) {
        await pool.query(
          `INSERT INTO model_service_types (model_key, model_no, main_group, service_type, status, entered_by)
           VALUES (upper($1), $1, $2, $3, 'unverified', $4)`,
          [m, g, t, profileId],
        );
        await pool.query(
          `INSERT INTO model_service_type_requests (model_key, model_no, kind, requested_type, requested_by)
           VALUES (upper($1), $1, 'new', $2, $3)`,
          [m, t, profileId],
        );
      }
      const cleanPreview = await reviews.cleanupPreview();
      assert.ok(cleanPreview.rows.some((r) => r.modelNo === oldDefault));
      assert.ok(!cleanPreview.rows.some((r) => r.modelNo === oldOdd));
      assert.ok(((await reviews.list('open')).defaultTypeOpenCount ?? 0) >= 1);
      const done = await reviews.cleanupApply(profileId);
      assert.ok(done.closed >= 1);
      open = await reviews.list('open');
      assert.ok(!open.requests.some((r) => r.modelNo === oldDefault), 'default request closed');
      assert.ok(
        open.requests.some((r) => r.modelNo === oldOdd),
        'a real change stays for review',
      );

      // Mandatory: an item that is not MDA / SDA and has no type on file must be given one.
      await assert.rejects(() => makeCard({ mainGroup: 'TV' }), /Service type/);
      const tv = await makeCard({ mainGroup: 'TV', serviceType: 'AC' });
      assert.equal(tv.serviceType, 'AC');

      // 7. Re-apply: a job with no issued invoice is revised; one with an issued invoice is listed, not changed.
      await pool.query(
        `UPDATE service_job_cards SET service_charge = 0, grand_total = COALESCE(total_cost,0) WHERE id = ANY($1::bigint[])`,
        [[afterVerify.id, third.id]],
      );
      await pool.query(`UPDATE service_job_cards SET portal_invoice_no = $2 WHERE id = $1`, [
        third.id,
        `ST-INV-${randomUUID().slice(0, 8)}`,
      ]);
      const preview = await reviews.reapplyPreview();
      const mineRow = preview.rows.find((r) => r.id === String(afterVerify.id));
      const issuedRow = preview.rows.find((r) => r.id === String(third.id));
      assert.ok(mineRow && mineRow.status === 'will-change' && mineRow.newCharge > 0);
      assert.ok(issuedRow && issuedRow.status === 'invoice-issued');
      await reviews.reapplyApply(profileId, `st-7-${randomUUID()}`);
      const after = await pool.query<{ id: string; service_charge: string; grand_total: string }>(
        `SELECT id::text, service_charge, grand_total FROM service_job_cards WHERE id = ANY($1::bigint[])`,
        [[afterVerify.id, third.id]],
      );
      const byId = new Map(after.rows.map((r) => [r.id, r]));
      assert.equal(Number(byId.get(String(afterVerify.id))!.service_charge), mineRow.newCharge);
      assert.equal(
        Number(byId.get(String(third.id))!.service_charge),
        0,
        'issued invoice untouched',
      );
      await pool.query(
        `DELETE FROM audit_events WHERE action = 'service_type.reapply_charge' AND actor_profile_id = $1`,
        [profileId],
      );
    } finally {
      for (const id of jobCardIds) {
        await pool.query(
          `DELETE FROM audit_events WHERE target_type = 'service_job_card' AND target_id = $1`,
          [id],
        );
        await pool.query(`DELETE FROM service_job_cards WHERE id = $1`, [id]);
      }
      for (const id of appointmentIds) {
        await pool.query(
          `DELETE FROM audit_events WHERE target_type = 'appointment' AND target_id = $1`,
          [id],
        );
        await pool.query(`DELETE FROM appointments WHERE id = $1`, [id]);
      }
      await pool.query(`DELETE FROM model_service_type_requests WHERE model_no = $1`, [model]);
      await pool.query(`DELETE FROM model_service_types WHERE model_no = $1`, [model]);
      await pool.end();
    }
  },
);
