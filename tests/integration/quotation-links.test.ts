import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createQuotationService } from '../../apps/api/src/quotations/service.js';
import { createQuotationLinkService } from '../../apps/api/src/quotation-links/service.js';
import type { ApplicationAuth } from '../../apps/api/src/auth/application-auth.js';
import { createDbPool } from '../../packages/db/src/client.js';
import { migrate } from '../../packages/db/src/migrate.js';

const databaseUrl = process.env.DATABASE_URL;
const authFor = (profileId: string, permissions: string[]): ApplicationAuth => ({
  provider: 'local',
  subject: profileId,
  email: `qlink-${profileId}@example.test`,
  displayName: `QLink ${profileId}`,
  profileId,
  roles: ['user'],
  permissions,
});

test(
  'Quotation links: link old quotation, many jobs per quotation, unlink with reason, switch',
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
    const service = createQuotationLinkService(pool);
    const num = String(10000 + Math.floor(Math.random() * 80000));
    const tag = randomUUID().slice(0, 8);
    const qRef = `QO-2999-${num}`;
    const jRefs = [`JBC-2999-${num}`, `JBC-2998-${num}`];
    let profileId = '';
    try {
      profileId = (
        await pool.query<{ id: string }>(
          `INSERT INTO profiles (email, display_name) VALUES ($1, 'QLink tester') RETURNING id`,
          [`qlink-${tag}@example.test`],
        )
      ).rows[0].id;
      const admin = authFor(profileId, ['*']);
      const quotation = (
        await pool.query<{ id: string }>(
          `INSERT INTO quotations (quotation_reference, customer_name, contact_number, products, parts)
           VALUES ($1, 'QLINK CUSTOMER', '0501234567', '[{"partNo":"M1","description":"x"}]'::jsonb, '[]'::jsonb) RETURNING id`,
          [qRef],
        )
      ).rows[0].id;
      const jobIds: string[] = [];
      for (const n of [1, 2]) {
        jobIds.push(
          (
            await pool.query<{ id: string }>(
              `INSERT INTO service_job_cards (job_card_reference, customer_name, customer_contact, job_final_status, warranty_status, status, source_type)
               VALUES ($1, 'QLINK CUSTOMER', '0501234567', 'Repair Completed', 'In Warranty', 'Open', 'Walk-in') RETURNING id`,
              [jRefs[n - 1]],
            )
          ).rows[0].id,
        );
      }

      const before = await service.overview(admin);
      assert.equal(before.linkingEnabled, true);

      const hints = await service.suggestions(quotation, '');
      assert.ok(
        hints.suggested.some((j) => j.id === jobIds[0]),
        'same customer is suggested',
      );

      // Closed and In Warranty jobs can be linked for the record, and one quotation can hold two.
      await service.linkExisting(admin, quotation, { jobCardId: jobIds[0], note: 'old one' });
      const state = await service.linkExisting(admin, quotation, {
        jobCardId: jobIds[1],
        note: '',
      });
      assert.equal(state[quotation].jobs.length, 2);
      await assert.rejects(
        service.linkExisting(admin, quotation, { jobCardId: jobIds[0], note: '' }),
        /already has a quotation/,
      );
      const charge = await pool.query(
        `SELECT warranty_status, job_final_status FROM service_job_cards WHERE id = $1`,
        [jobIds[0]],
      );
      assert.equal(
        charge.rows[0].warranty_status,
        'In Warranty',
        'link changes nothing on the job',
      );
      assert.equal(charge.rows[0].job_final_status, 'Repair Completed');

      // Modification #460: the service charge for a new quotation, without VAT.
      await pool.query(`UPDATE service_job_cards SET service_type = 'MDA Standard' WHERE id = $1`, [
        jobIds[0],
      ]);
      await pool.query(`UPDATE service_job_cards SET service_type = 'AC' WHERE id = $1`, [
        jobIds[1],
      ]);
      const { charges } = await service.jobCharges(jobIds);
      const mda = charges.find((c) => c.jobCardId === jobIds[0]);
      assert.ok(mda?.rate, 'MDA Standard has a Rate card line');
      assert.equal(mda.unitPrice, Math.round((mda.rate / 1.05) * 100) / 100);
      assert.equal(charges.find((c) => c.jobCardId === jobIds[1])?.unitPrice, null);

      const after = await service.unlink(admin, quotation, {
        jobCardId: jobIds[0],
        reason: 'Wrong unit',
      });
      assert.equal(after[quotation].jobs.length, 1);
      const log = await service.log(quotation);
      assert.deepEqual(log.rows.map((r) => r.action).sort(), ['link', 'link', 'unlink']);
      assert.equal(log.rows.find((r) => r.action === 'unlink')?.note, 'Wrong unit');

      // Switch off blocks linking, unlink still works.
      await service.setSwitch(admin, false);
      await assert.rejects(
        service.linkExisting(admin, quotation, { jobCardId: jobIds[0], note: '' }),
        /switched off/,
      );
      await service.unlink(admin, quotation, { jobCardId: jobIds[1], reason: 'Clean up' });
      const off = await service.overview(admin);
      assert.equal(off.linkingEnabled, false);
      assert.ok(off.switchLog.length >= 1);
      await service.setSwitch(admin, true);

      // Bell items reach unlink / manage holders only.
      assert.ok((await service.bellItems(admin)).length > 0);
      assert.equal((await service.bellItems(authFor(profileId, ['quotation.read']))).length, 0);
    } finally {
      await pool.query(`DELETE FROM quotation_link_log WHERE quotation_reference = $1`, [qRef]);
      await pool.query(
        `DELETE FROM job_card_quotation_links WHERE job_card_id IN (SELECT id FROM service_job_cards WHERE job_card_reference = ANY($1))`,
        [jRefs],
      );
      await pool.query(`DELETE FROM service_job_cards WHERE job_card_reference = ANY($1)`, [jRefs]);
      await pool.query(`DELETE FROM quotations WHERE quotation_reference = $1`, [qRef]);
      await pool.query(`UPDATE quotation_link_settings SET linking_enabled = true WHERE id = 1`);
      await pool.end();
    }
  },
);

test(
  'Job-first quotation: only Customer approval pending + Out Warranty jobs of one customer, one transaction',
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
    const service = createQuotationLinkService(pool);
    const num = 10000 + Math.floor(Math.random() * 80000);
    const refs = [1, 2, 3, 4, 5].map((n) => `JBC-2997-${num + n}`);
    let profileId = '';
    let quotationId = '';
    try {
      profileId = (
        await pool.query<{ id: string }>(
          `INSERT INTO profiles (email, display_name) VALUES ($1, 'QJob tester') RETURNING id`,
          [`qjob-${randomUUID()}@example.test`],
        )
      ).rows[0].id;
      const admin = authFor(profileId, ['*']);
      const job = async (ref: string, over: Record<string, string> = {}) =>
        (
          await pool.query<{ id: string }>(
            `INSERT INTO service_job_cards (job_card_reference, customer_name, customer_type, customer_contact,
               job_final_status, warranty_status, status, source_type, model_no)
             VALUES ($1, $2, 'B2B', '0501234567', $3, $4, 'Open', 'Walk-in', 'M1') RETURNING id`,
            [
              ref,
              over.customer ?? 'QJOB SCHOOL',
              over.jobStatus ?? 'Customer approval pending',
              over.warranty ?? 'Out Warranty',
            ],
          )
        ).rows[0].id;
      const good1 = await job(refs[0]);
      const good2 = await job(refs[1]);
      const wip = await job(refs[2], { jobStatus: 'WIP' });
      const inWarranty = await job(refs[3], { warranty: 'In Warranty' });
      const other = await job(refs[4], { customer: 'ANOTHER SCHOOL' });
      const quotation = {
        quotationDate: '2026-12-23',
        customerName: 'ignored',
        contactNumber: '0501234567',
        erpStatus: 'Pending invoice',
        quotationStatus: 'Pending',
        products: [
          { unitKey: `j${good1}`, partNo: 'M1', description: 'Chiller', qty: 1, unitPrice: 150 },
          { unitKey: `j${good2}`, partNo: 'M1', description: 'Chiller', qty: 1, unitPrice: 95 },
        ],
        parts: [],
        labourAmount: 40,
      };
      for (const bad of [wip, inWarranty, other]) {
        await assert.rejects(
          service.createFromJobs(admin, { quotation, jobCardIds: [good1, bad] }),
          (error: Error) => /status|In Warranty|same customer/.test(error.message),
        );
      }
      const none = await pool.query(
        `SELECT count(*)::int AS n FROM job_card_quotation_links WHERE job_card_id = ANY($1::bigint[])`,
        [[good1, good2]],
      );
      assert.equal(none.rows[0].n, 0, 'a refused request creates nothing');

      const created = await service.createFromJobs(admin, {
        quotation,
        jobCardIds: [good1, good2],
      });
      quotationId = created.id;
      assert.equal(
        created.customerName,
        'QJOB SCHOOL',
        'customer comes from the jobs, not the form',
      );
      assert.equal(Number(created.grandTotal), 299.25);
      const dubaiToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(
        new Date(),
      );
      assert.equal(String(created.quotationDate).slice(0, 10), dubaiToday);
      const state = await service.stateFor([created.id]);
      assert.equal(state[created.id].jobs.length, 2);
      assert.ok(state[created.id].jobs.every((j) => j.linkKind === 'new'));
      // A job can never be in two quotations.
      await assert.rejects(
        service.createFromJobs(admin, { quotation, jobCardIds: [good1] }),
        /already has a quotation/,
      );
      // A combined quotation cannot be linked as an old one.
      await assert.rejects(
        service.linkExisting(admin, created.id, { jobCardId: wip, note: '' }),
        /made from job cards/,
      );
      // The saved quotation keeps the customer of its jobs, and counts its job cards.
      const quotes = createQuotationService(pool);
      await assert.rejects(
        quotes.update(created.id, { ...quotation, customerName: 'SOMEONE ELSE' }, profileId),
        /customer name and customer type cannot be changed/,
      );
      const detail = await quotes.detail(created.id);
      assert.equal(detail.jobCardCount, 2);
      // Unlinking one job leaves the other.
      const after = await service.unlink(admin, created.id, {
        jobCardId: good1,
        reason: 'Wrong job',
      });
      assert.equal(after[created.id].jobs.length, 1);
    } finally {
      if (quotationId) {
        await pool.query(`DELETE FROM quotation_link_log WHERE quotation_id = $1`, [quotationId]);
        await pool.query(`DELETE FROM job_card_quotation_links WHERE quotation_id = $1`, [
          quotationId,
        ]);
        await pool.query(`DELETE FROM quotations WHERE id = $1`, [quotationId]);
      }
      await pool.query(`DELETE FROM service_job_cards WHERE job_card_reference = ANY($1)`, [refs]);
      await pool.end();
    }
  },
);
