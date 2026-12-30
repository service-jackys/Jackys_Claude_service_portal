import type { Pool } from 'pg';
import { z } from 'zod';
import { insertAuditEvent } from '../../../../packages/db/src/audit.js';
import {
  countQuotationLinkState,
  deleteQuotationJobLink,
  findJobForLink,
  insertLinkLog,
  insertQuotationJobLink,
  linkStateForQuotations,
  listJobsForCharge,
  listLinkLog,
  listPickableJobs,
  readLinkingSwitch,
  recentWarrantyChanges,
  searchAnyJobs,
  setNoJobOldRecord,
  suggestJobsForQuotation,
  writeLinkingSwitch,
} from '../../../../packages/db/src/quotation-links.js';
import {
  findModelServiceType,
  isServiceType,
} from '../../../../packages/db/src/model-service-types.js';
import { withTransaction } from '../../../../packages/db/src/transaction.js';
import type { ApplicationAuth } from '../auth/application-auth.js';
import { createQuotationWithClient } from '../quotations/service.js';
import {
  fallbackServiceType,
  serviceChargeRate,
  type RateCardSection,
} from '../job-cards/service-type.js';
import { createPricingConfigService } from '../pricing-config/service.js';

// Modification #420: job-first quotations and the old-quotation link clean-up.

export class QuotationLinkError extends Error {
  constructor(
    public readonly code: 'not-found' | 'forbidden' | 'invalid' | 'conflict',
    message: string,
  ) {
    super(message);
  }
}

export const linkExistingSchema = z
  .object({
    jobCardId: z.string().regex(/^\d+$/),
    note: z.string().trim().max(500).optional().default(''),
  })
  .strict();
export const unlinkSchema = z
  .object({
    jobCardId: z.string().regex(/^\d+$/),
    reason: z.string().trim().min(3, 'Write the reason for unlinking.').max(500),
  })
  .strict();
export const createFromJobsSchema = z
  .object({
    quotation: z.record(z.unknown()),
    jobCardIds: z.array(z.string().regex(/^\d+$/)).min(1, 'Tick at least one job card.').max(50),
  })
  .strict();
export const jobChargesSchema = createFromJobsSchema.pick({ jobCardIds: true }).strict();
export const switchSchema = z.object({ enabled: z.boolean() }).strict();
export const markNoJobSchema = z.object({ noJob: z.boolean() }).strict();

const has = (auth: ApplicationAuth, code: string) =>
  auth.permissions.includes('*') || auth.permissions.includes(code);
const actorOf = (auth: ApplicationAuth) => auth.displayName || auth.email || 'Unknown';

export function createQuotationLinkService(pool: Pool) {
  const pricing = createPricingConfigService(pool);

  /**
   * Modification #460: the Out Warranty service charge each job would bill, to fill a new
   * quotation. Same Rate card rule as the job card. Rate card prices include 5% VAT and the
   * quotation adds VAT itself, so the unit price is returned without it. No line gives null.
   */
  async function jobCharges(jobCardIds: string[]) {
    const rateCard = await pricing.get('rate_card');
    const sections = (rateCard.payload ?? []) as RateCardSection[];
    const client = await pool.connect();
    try {
      const charges = [];
      for (const job of await listJobsForCharge(client, jobCardIds)) {
        const master = await findModelServiceType(client, job.modelNo);
        const serviceType = isServiceType(job.serviceType)
          ? job.serviceType
          : (master?.serviceType ?? fallbackServiceType(job.mainGroup));
        const rate = serviceChargeRate(sections, serviceType, 'Out Warranty');
        charges.push({
          jobCardId: job.id,
          jobCardReference: job.jobCardReference,
          serviceType,
          rate,
          unitPrice: rate === null ? null : Math.round((rate / 1.05) * 100) / 100,
        });
      }
      return { charges };
    } finally {
      client.release();
    }
  }

  async function overview(auth: ApplicationAuth) {
    const client = await pool.connect();
    try {
      const sw = await readLinkingSwitch(client);
      const counts = await countQuotationLinkState(client);
      const log = has(auth, 'quotation_link.manage')
        ? await listLinkLog(client, { actions: ['switch_on', 'switch_off'], limit: 30 })
        : [];
      return {
        linkingEnabled: sw.enabled,
        switchUpdatedAt: sw.updatedAt,
        switchUpdatedBy: sw.updatedBy,
        counts,
        can: {
          link: has(auth, 'quotation_link.link'),
          unlink: has(auth, 'quotation_link.unlink'),
          manage: has(auth, 'quotation_link.manage'),
        },
        switchLog: log,
      };
    } finally {
      client.release();
    }
  }

  async function stateFor(ids: string[]) {
    const clean = ids.filter((id) => /^\d+$/.test(id)).slice(0, 500);
    const client = await pool.connect();
    try {
      const map = await linkStateForQuotations(client, clean);
      return Object.fromEntries(map.entries());
    } finally {
      client.release();
    }
  }

  async function suggestions(quotationId: string, search: string) {
    if (!/^\d+$/.test(quotationId)) throw new QuotationLinkError('invalid', 'Choose a quotation.');
    const client = await pool.connect();
    try {
      const suggested = await suggestJobsForQuotation(client, quotationId);
      const found = search.trim().length >= 2 ? await searchAnyJobs(client, search) : [];
      return { suggested, found };
    } finally {
      client.release();
    }
  }

  async function pickList(search: string) {
    const client = await pool.connect();
    try {
      return { jobs: await listPickableJobs(client, search) };
    } finally {
      client.release();
    }
  }

  /**
   * Job-first quotation: create the quotation and link the ticked job cards in one transaction.
   * Only Customer approval pending + Out Warranty jobs, all of the same customer and type, and no
   * job that already has a quotation.
   */
  async function createFromJobs(
    auth: ApplicationAuth,
    input: z.infer<typeof createFromJobsSchema>,
  ) {
    const ids = [...new Set(input.jobCardIds)];
    const quotation = await withTransaction(pool, async (client) => {
      const jobs = [];
      for (const id of ids.sort((a, b) => Number(a) - Number(b))) {
        const job = await findJobForLink(client, id, true);
        if (!job) throw new QuotationLinkError('not-found', 'A ticked job card was not found.');
        jobs.push(job);
      }
      const norm = (v: string | null) => (v ?? '').trim().toLowerCase();
      for (const job of jobs) {
        const ref = job.jobCardReference;
        if (job.sourceQuotationId || job.linkedQuotationId)
          throw new QuotationLinkError('conflict', `${ref} already has a quotation.`);
        if (job.jobFinalStatus !== 'Customer approval pending')
          throw new QuotationLinkError(
            'invalid',
            `${ref}: set the job status to Customer approval pending first.`,
          );
        if (job.warrantyStatus !== 'Out Warranty')
          throw new QuotationLinkError(
            'invalid',
            `${ref} is In Warranty. Change it to Out Warranty on the job card first.`,
          );
        if (
          norm(job.customerName) !== norm(jobs[0].customerName) ||
          norm(job.customerType) !== norm(jobs[0].customerType)
        )
          throw new QuotationLinkError(
            'invalid',
            'All ticked jobs must be for the same customer and customer type.',
          );
      }
      const first = jobs[0];
      const created = await createQuotationWithClient(
        client,
        {
          ...input.quotation,
          // The quotation date is set by the system (Dubai today), never by the person.
          quotationDate: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(
            new Date(),
          ),
          customerName: first.customerName || undefined,
          customerType: first.customerType || undefined,
          b2bBranchSchool: first.b2bBranchSchool || undefined,
          warrantyStatus: 'Out Warranty',
        },
        auth.profileId,
      );
      for (const job of jobs) {
        await insertQuotationJobLink(client, {
          jobCardId: job.id,
          quotationId: created.id,
          profileId: auth.profileId,
          kind: 'new',
          note: null,
        });
        await insertLinkLog(client, {
          profileId: auth.profileId,
          actorName: actorOf(auth),
          action: 'link',
          quotationId: created.id,
          quotationReference: created.quotationReference,
          jobCardId: job.id,
          jobCardReference: job.jobCardReference,
          note: 'Quotation made from this job card',
        });
      }
      await insertAuditEvent(client, {
        actorProfileId: auth.profileId,
        action: 'quotation.created_from_jobs',
        targetType: 'quotation',
        targetId: created.id,
        metadata: { jobCardIds: jobs.map((j) => j.id) },
      });
      return created;
    });
    return quotation;
  }

  /** Link an OLD quotation to a job card that already exists. For the record only: no charge or status change. */
  async function linkExisting(
    auth: ApplicationAuth,
    quotationId: string,
    input: z.infer<typeof linkExistingSchema>,
  ) {
    await withTransaction(pool, async (client) => {
      const sw = await readLinkingSwitch(client);
      if (!sw.enabled)
        throw new QuotationLinkError('forbidden', 'Linking old quotations is switched off.');
      const q = await client.query<{ id: string; reference: string; newLinks: number }>(
        `SELECT q.id::text, q.quotation_reference AS reference,
                (SELECT count(*) FROM job_card_quotation_links l
                  WHERE l.quotation_id = q.id AND l.link_kind = 'new')::int AS "newLinks"
           FROM quotations q WHERE q.id = $1 FOR UPDATE`,
        [quotationId],
      );
      const quotation = q.rows[0];
      if (!quotation) throw new QuotationLinkError('not-found', 'Quotation not found.');
      if (quotation.newLinks > 0)
        throw new QuotationLinkError(
          'conflict',
          'This quotation was made from job cards. Only old quotations can be linked here.',
        );
      const job = await findJobForLink(client, input.jobCardId, true);
      if (!job) throw new QuotationLinkError('not-found', 'Job card not found.');
      if (job.sourceQuotationId || job.linkedQuotationId)
        throw new QuotationLinkError('conflict', 'This job card already has a quotation.');
      await insertQuotationJobLink(client, {
        jobCardId: job.id,
        quotationId: quotation.id,
        profileId: auth.profileId,
        kind: 'old',
        note: input.note || null,
      });
      await setNoJobOldRecord(client, quotation.id, false);
      await insertLinkLog(client, {
        profileId: auth.profileId,
        actorName: actorOf(auth),
        action: 'link',
        quotationId: quotation.id,
        quotationReference: quotation.reference,
        jobCardId: job.id,
        jobCardReference: job.jobCardReference,
        note: input.note || null,
      });
      await insertAuditEvent(client, {
        actorProfileId: auth.profileId,
        action: 'quotation.job_linked',
        targetType: 'quotation',
        targetId: quotation.id,
        metadata: {
          jobCardId: job.id,
          jobCardReference: job.jobCardReference,
          forTheRecordOnly: true,
        },
      });
    });
    return stateFor([quotationId]);
  }

  async function unlink(
    auth: ApplicationAuth,
    quotationId: string,
    input: z.infer<typeof unlinkSchema>,
  ) {
    await withTransaction(pool, async (client) => {
      const q = await client.query<{ reference: string }>(
        `SELECT quotation_reference AS reference FROM quotations WHERE id = $1 FOR UPDATE`,
        [quotationId],
      );
      if (!q.rows[0]) throw new QuotationLinkError('not-found', 'Quotation not found.');
      const job = await findJobForLink(client, input.jobCardId, true);
      if (!job) throw new QuotationLinkError('not-found', 'Job card not found.');
      if (!(await deleteQuotationJobLink(client, input.jobCardId, quotationId)))
        throw new QuotationLinkError('not-found', 'This job card is not linked to this quotation.');
      await insertLinkLog(client, {
        profileId: auth.profileId,
        actorName: actorOf(auth),
        action: 'unlink',
        quotationId,
        quotationReference: q.rows[0].reference,
        jobCardId: job.id,
        jobCardReference: job.jobCardReference,
        note: input.reason,
      });
      await insertAuditEvent(client, {
        actorProfileId: auth.profileId,
        action: 'quotation.job_unlinked',
        targetType: 'quotation',
        targetId: quotationId,
        metadata: {
          jobCardId: job.id,
          jobCardReference: job.jobCardReference,
          reason: input.reason,
        },
      });
    });
    return stateFor([quotationId]);
  }

  async function markNoJob(auth: ApplicationAuth, quotationId: string, noJob: boolean) {
    await withTransaction(pool, async (client) => {
      const q = await client.query<{ reference: string; linked: boolean }>(
        `SELECT quotation_reference AS reference,
                (EXISTS (SELECT 1 FROM job_card_quotation_links l WHERE l.quotation_id = quotations.id)
                 OR EXISTS (SELECT 1 FROM service_job_cards j WHERE j.quotation_id = quotations.id)) AS linked
           FROM quotations WHERE id = $1 FOR UPDATE`,
        [quotationId],
      );
      if (!q.rows[0]) throw new QuotationLinkError('not-found', 'Quotation not found.');
      if (noJob && q.rows[0].linked)
        throw new QuotationLinkError('conflict', 'This quotation already has a job card.');
      await setNoJobOldRecord(client, quotationId, noJob);
      if (noJob)
        await insertLinkLog(client, {
          profileId: auth.profileId,
          actorName: actorOf(auth),
          action: 'mark_no_job',
          quotationId,
          quotationReference: q.rows[0].reference,
          note: 'Marked as an old record with no job card',
        });
    });
    return stateFor([quotationId]);
  }

  async function setSwitch(auth: ApplicationAuth, enabled: boolean) {
    await withTransaction(pool, async (client) => {
      const current = await readLinkingSwitch(client);
      if (current.enabled === enabled) return;
      await writeLinkingSwitch(client, enabled, auth.profileId);
      await insertLinkLog(client, {
        profileId: auth.profileId,
        actorName: actorOf(auth),
        action: enabled ? 'switch_on' : 'switch_off',
        note: enabled ? 'Linking turned on' : 'Linking turned off',
      });
      await insertAuditEvent(client, {
        actorProfileId: auth.profileId,
        action: 'quotation_link.switch_changed',
        targetType: 'quotation_link_settings',
        targetId: '1',
        metadata: { enabled },
      });
    });
    return overview(auth);
  }

  async function log(quotationId?: string) {
    const client = await pool.connect();
    try {
      return {
        rows: await listLinkLog(client, {
          actions: ['link', 'unlink', 'mark_no_job'],
          quotationId: quotationId && /^\d+$/.test(quotationId) ? quotationId : undefined,
          limit: 200,
        }),
      };
    } finally {
      client.release();
    }
  }

  /** Bell items for Service Head and permission holders: link, unlink, switch change, warranty change (last 14 days). */
  async function bellItems(auth: ApplicationAuth) {
    if (!has(auth, 'quotation_link.unlink') && !has(auth, 'quotation_link.manage')) return [];
    const client = await pool.connect();
    try {
      const rows = await listLinkLog(client, { limit: 25 });
      const cutoff = Date.now() - 14 * 86_400_000;
      const items = rows
        .filter((r) => new Date(r.occurredAt).getTime() > cutoff)
        .map((r) => {
          const what =
            r.action === 'link'
              ? `${r.jobCardReference} linked to ${r.quotationReference}`
              : r.action === 'unlink'
                ? `${r.jobCardReference} unlinked from ${r.quotationReference}`
                : r.action === 'mark_no_job'
                  ? `${r.quotationReference} marked as an old record with no job`
                  : r.note || 'Linking switch changed';
          return {
            id: `qlink:${r.id}`,
            kind: 'quotation_link',
            title: `Quotation: ${what}`,
            detail: `By ${r.actorName}${r.action === 'unlink' && r.note ? `. Reason: ${r.note}` : ''}.`,
            at: new Date(r.occurredAt),
            link: 'quotations',
            level: 'info' as const,
          };
        });
      for (const w of await recentWarrantyChanges(client, 14)) {
        items.push({
          id: `qlink-warranty:${w.id}`,
          kind: 'quotation_link',
          title: `Warranty changed to Out Warranty: ${String(w.metadata.jobCardReference ?? 'job card')}`,
          detail: `By ${w.who ?? 'a user'}. This changes who pays, so please check it.`,
          at: new Date(w.at),
          link: 'job-cards',
          level: 'info' as const,
        });
      }
      return items;
    } finally {
      client.release();
    }
  }

  return {
    jobCharges,
    overview,
    stateFor,
    createFromJobs,
    suggestions,
    pickList,
    linkExisting,
    unlink,
    markNoJob,
    setSwitch,
    log,
    bellItems,
  };
}
export type QuotationLinkService = ReturnType<typeof createQuotationLinkService>;
