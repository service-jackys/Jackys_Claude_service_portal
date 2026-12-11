import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createInvoiceService } from '../../apps/api/src/invoices/service.js';
import { createAppointmentService } from '../../apps/api/src/appointments/service.js';
import {
  ServiceJobCardError,
  createServiceJobCardService,
} from '../../apps/api/src/job-cards/service.js';
import { mdaStandardRate } from '../../apps/api/src/job-cards/billing.js';
import { createPricingConfigService } from '../../apps/api/src/pricing-config/service.js';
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
  'Billing: warranty drives job type and payer, and the customer must pay before Delivered',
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
    const appointmentIds: string[] = [];
    const jobCardIds: string[] = [];
    let profileId: string | undefined;
    let nextDay = 40;

    async function makeCard(overrides: Record<string, unknown>) {
      const appointment = await appointmentService.create(
        {
          customerType: 'B2C',
          customerName: 'Billing Customer',
          contactNumber: '0500000700',
          faultDescription: 'Billing integration appointment',
          appointmentDate: dayOffset(nextDay++),
          jobWarranty: 'In Warranty',
          salesman: 'Billing Salesman',
          ...overrides,
        },
        profileId!,
        `billing-appt-${randomUUID()}`,
      );
      appointmentIds.push(appointment.id);
      await appointmentService.changeStatus(
        appointment.id,
        { status: 'In Progress' },
        profileId!,
        `billing-progress-${randomUUID()}`,
      );
      await appointmentService.changeStatus(
        appointment.id,
        { status: 'Completed', reason: 'Visit done' },
        profileId!,
        `billing-complete-${randomUUID()}`,
      );
      const card = await jobCardService.create(
        appointment.id,
        { serviceType: 'AC' },
        profileId!,
        `billing-card-${randomUUID()}`,
      );
      jobCardIds.push(card.id);
      return card;
    }

    try {
      const profile = await pool.query<{ id: string }>(
        `INSERT INTO profiles (email, display_name) VALUES ($1, 'Billing integration') RETURNING id`,
        [`billing-${randomUUID()}@example.test`],
      );
      profileId = profile.rows[0].id;

      // In warranty: CSIJW, billed to the channel the billing rule picks.
      const gems = await makeCard({
        customerType: 'B2B',
        b2bBranchSchool: 'GEMS Billing Test School',
        salesman: 'Raneesh Jose',
      });
      assert.equal(gems.billingJobType, 'CSIJW');
      assert.equal(gems.paymentBy, 'Sales channel');
      assert.equal(gems.billToChannel, 'JDI');

      // The technician voids the warranty: a reason is mandatory.
      const card = await makeCard({});
      assert.equal(card.billingJobType, 'CSIJW');
      await assert.rejects(
        jobCardService.updateContent(
          card.id,
          { finalWarrantyStatus: 'Out Warranty' },
          profileId,
          'billing-void-no-reason',
        ),
        blocked,
      );
      const voided = await jobCardService.updateContent(
        card.id,
        {
          finalWarrantyStatus: 'Out Warranty',
          warrantyOverrideReason: 'Customer-induced damage',
          serviceCharge: 120,
        },
        profileId,
        'billing-void',
      );
      assert.equal(voided.billingJobType, 'CSIJO');
      assert.equal(voided.paymentBy, 'Customer');
      assert.equal(voided.billToChannel, null);
      assert.equal(voided.warrantyOverrideReason, 'Customer-induced damage');

      await jobCardService.updateContent(
        card.id,
        { jobFinalStatus: 'Repair Completed' },
        profileId,
        'billing-repaired',
      );

      // Customer pays: no invoice -> blocked, invoice but no payment -> blocked.
      await assert.rejects(
        jobCardService.updateContent(
          card.id,
          { jobFinalStatus: 'Delivered', stickerAttached: true },
          profileId,
          'billing-deliver-no-invoice',
        ),
        (error: unknown) => blocked(error) && /tax invoice/.test((error as Error).message),
      );
      await assert.rejects(
        jobCardService.updateContent(
          card.id,
          { jobFinalStatus: 'Delivered', stickerAttached: true, invoiceNo: 'INV-BILL-1' },
          profileId,
          'billing-deliver-unpaid',
        ),
        (error: unknown) => blocked(error) && /tax invoice/.test((error as Error).message),
      );
      // Confirming needs a payment mode.
      await assert.rejects(
        jobCardService.updateContent(
          card.id,
          { invoiceNo: 'INV-BILL-1', paymentConfirmed: true },
          profileId,
          'billing-confirm-no-mode',
        ),
        blocked,
      );
      const delivered = await jobCardService.updateContent(
        card.id,
        {
          jobFinalStatus: 'Delivered',
          stickerAttached: true,
          invoiceNo: 'INV-BILL-1',
          invoiceDate: dayOffset(0),
          paymentMode: 'Bank transfer',
          paymentReference: 'TRX-1',
          paymentConfirmed: true,
        },
        profileId,
        'billing-deliver-paid',
      );
      assert.equal(delivered.finalStatus, 'Delivered');
      assert.equal(delivered.jobFinalStatus, 'Repair Completed');
      assert.ok(delivered.paymentConfirmedAt);
      assert.equal(delivered.paymentMode, 'Bank transfer');

      // Out of warranty billed to the channel: no payment gate.
      const channelCard = await makeCard({
        customerType: 'B2B',
        b2bBranchSchool: 'Plain School',
        jobWarranty: 'Out Warranty',
      });
      assert.equal(channelCard.billingJobType, 'CSIJO');
      assert.equal(channelCard.paymentBy, 'Sales channel');
      await jobCardService.updateContent(
        channelCard.id,
        { serviceCharge: 300, jobFinalStatus: 'Repair Completed' },
        profileId,
        'billing-channel-repaired',
      );
      const channelDelivered = await jobCardService.updateContent(
        channelCard.id,
        { jobFinalStatus: 'Delivered', stickerAttached: true },
        profileId,
        'billing-channel-delivered',
      );
      assert.equal(channelDelivered.finalStatus, 'Delivered');

      // Accounts ledger: the paid customer job and the channel job both show,
      // each with its bill-to party, stage and amount; totals cover the filter.
      const invoiceService = createInvoiceService(pool);
      const paid = await invoiceService.ledger({ search: card.jobCardReference });
      assert.equal(paid.rows.length, 1);
      assert.equal(paid.rows[0].stage, 'Paid');
      assert.equal(paid.rows[0].payer, 'Customer');
      assert.equal(paid.rows[0].billTo, 'Billing Customer');
      assert.equal(paid.rows[0].invoiceNo, 'INV-BILL-1');
      assert.equal(paid.totals.billedAmount, 120);
      const viaChannel = await invoiceService.ledger({ search: channelCard.jobCardReference });
      assert.equal(viaChannel.rows.length, 1);
      assert.equal(viaChannel.rows[0].stage, 'Internal billing');
      assert.equal(viaChannel.rows[0].billedAmount, 300);
      assert.equal(viaChannel.statement.length, 1);
      assert.equal(viaChannel.statement[0].nonWarrantyAmount, 300);
      assert.equal(viaChannel.statement[0].notInvoicedAmount, 0);
      assert.equal(viaChannel.totals.internalAmount, 300);
      // A warranty job with a charge is internal billing: it shows in the ledger with
      // its own stage but never counts as "not yet invoiced" (no ERP invoice is expected).
      const warrantyCard = await makeCard({});
      assert.equal(warrantyCard.billingJobType, 'CSIJW');
      await jobCardService.updateContent(
        warrantyCard.id,
        { serviceCharge: 50 },
        profileId,
        'billing-warranty-charge',
      );
      const internal = await invoiceService.ledger({ search: warrantyCard.jobCardReference });
      assert.equal(internal.rows.length, 1);
      assert.equal(internal.rows[0].stage, 'Internal billing');
      assert.equal(internal.totals.billedAmount, 50);
      assert.equal(internal.totals.internalAmount, 50);
      assert.equal(internal.totals.notInvoicedAmount, 0);
      assert.equal(internal.totals.invoicedAmount, 0);
      assert.equal(internal.statement[0].notInvoicedAmount, 0);
      const stageOnly = await invoiceService.ledger({
        stage: 'Paid',
        search: card.jobCardReference,
      });
      assert.equal(stageOnly.total, 1);
      const exported = await invoiceService.exportLedger(
        { search: card.jobCardReference },
        profileId,
        'billing-export',
      );
      assert.equal(exported.rows, 1);
      assert.match(exported.fileName, /^Billing_/);
      await pool.query(`DELETE FROM audit_events WHERE request_id = 'billing-export'`);

      // A direct customer (B2C) job under warranty needs a salesman: it is billed internally
      // to the salesman's sales channel, which fills in from the salesman master.
      await pool.query(
        `INSERT INTO salesmen (name, sales_channel) VALUES ('B2C Warranty Salesman', 'JDI')
         ON CONFLICT (lower(name)) DO UPDATE SET sales_channel = 'JDI', active = true`,
      );
      const noSalesman = await makeCard({ salesman: undefined });
      assert.equal(noSalesman.customerType, 'B2C');
      assert.equal(noSalesman.billingJobType, 'CSIJW');
      await assert.rejects(
        jobCardService.updateContent(
          noSalesman.id,
          { complaint: 'Needs a salesman' },
          profileId,
          'billing-b2c-no-salesman',
        ),
        (error: unknown) =>
          (error as { code?: string }).code === 'salesman-required' &&
          /Choose the salesman/.test((error as Error).message),
      );
      const withSalesman = await jobCardService.updateContent(
        noSalesman.id,
        { complaint: 'Needs a salesman', salesman: 'B2C Warranty Salesman', serviceCharge: 40 },
        profileId,
        'billing-b2c-salesman',
      );
      assert.equal(withSalesman.salesChannel, 'JDI');
      assert.equal(withSalesman.billToChannel, 'JDI');
      assert.equal(withSalesman.paymentBy, 'Sales channel');
      const b2cLedger = await invoiceService.ledger({ search: noSalesman.jobCardReference });
      assert.equal(b2cLedger.rows[0].stage, 'Internal billing');
      assert.equal(b2cLedger.rows[0].billTo, 'JDI');
      // Out of warranty, or cancelled, does not need one.
      const oowNoSalesman = await makeCard({ salesman: undefined, jobWarranty: 'Out Warranty' });
      await jobCardService.updateContent(
        oowNoSalesman.id,
        { complaint: 'Customer pays' },
        profileId,
        'billing-b2c-oow',
      );

      // Major appliances (MDA) bill the rate card's "MDA – Standard" charge, in
      // or out of warranty, whatever service charge was typed.
      const rateCard = await createPricingConfigService(pool).get('rate_card');
      const mdaRate = mdaStandardRate(rateCard.payload as Parameters<typeof mdaStandardRate>[0]);
      assert.ok(mdaRate && mdaRate > 0, 'the rate card has an MDA – Standard rate');
      const mdaCard = await makeCard({});
      const mda = await jobCardService.updateContent(
        mdaCard.id,
        {
          mainGroup: 'MDA',
          serviceCharge: 5,
          parts: [{ partNo: 'P1', description: 'Fan', qty: 2, unitPrice: 10 }],
        },
        profileId,
        'billing-mda',
      );
      assert.equal(Number(mda.serviceCharge), mdaRate);
      assert.equal(
        Number(mda.grandTotal),
        mdaRate + 20,
        'parts are added on top of the rate card charge',
      );
      const mdaOow = await jobCardService.updateContent(
        mdaCard.id,
        { finalWarrantyStatus: 'Out Warranty', warrantyOverrideReason: 'Misuse', serviceCharge: 1 },
        profileId,
        'billing-mda-oow',
      );
      assert.equal(Number(mdaOow.serviceCharge), mdaRate, 'same charge out of warranty');
      // In the ledger by default, billed to the channel when the customer does not pay.
      await pool.query(`UPDATE service_job_cards SET payment_by = NULL WHERE id = $1`, [
        mdaCard.id,
      ]);
      const mdaLedger = await invoiceService.ledger({ search: mdaCard.jobCardReference });
      assert.equal(mdaLedger.rows.length, 1);
      assert.equal(mdaLedger.rows[0].billedAmount, mdaRate + 20);
      assert.equal(mdaLedger.rows[0].payer, 'Sales channel');
      assert.equal(mdaLedger.rows[0].stage, 'Internal billing');
      const channelOnly = await invoiceService.ledger({
        payer: 'Sales channel',
        search: mdaCard.jobCardReference,
      });
      assert.equal(channelOnly.total, 1);
      // Modification #383: small appliances (SDA) bill the rate card SDA line too (in warranty here).
      const sdaCard = await makeCard({});
      const sda = await jobCardService.updateContent(
        sdaCard.id,
        { mainGroup: 'SDA', serviceCharge: 33 },
        profileId,
        'billing-sda',
      );
      const sdaRate = (
        (rateCard.payload as { activities: { name: string; rate: number }[] }[])[0]?.activities ??
        []
      ).find((a) => a.name === 'SDA')?.rate;
      assert.equal(Number(sda.serviceCharge), sdaRate, 'SDA bills the Warranty Repairs SDA line');
      // Other product groups (no service type) keep the typed service charge.
      const otherCard = await makeCard({});
      const other = await jobCardService.updateContent(
        otherCard.id,
        { mainGroup: 'TV', serviceCharge: 33 },
        profileId,
        'billing-other',
      );
      assert.equal(Number(other.serviceCharge), 33);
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
      await pool.query(`DELETE FROM salesmen WHERE name = 'B2C Warranty Salesman'`);
      if (profileId) await pool.query(`DELETE FROM profiles WHERE id = $1`, [profileId]);
      await pool.end();
    }
  },
);
