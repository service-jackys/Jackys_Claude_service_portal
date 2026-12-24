import { randomUUID } from 'node:crypto';
import { createFleetService } from '../fleet/service.js';
import type { Pool } from 'pg';
import { insertAuditEvent } from '../../../../packages/db/src/audit.js';
import {
  closeSiblingRequests,
  countOpenServiceTypeRequests,
  findServiceTypeRequest,
  findModelServiceType,
  isServiceType,
  listModelServiceTypes,
  listServiceTypeRequests,
  resolveServiceTypeRequest,
  setModelServiceType,
  type ServiceType,
} from '../../../../packages/db/src/model-service-types.js';
import { withTransaction } from '../../../../packages/db/src/transaction.js';
import { jobOutcomeStatuses } from '../../../../packages/contracts/src/index.js';
import { createPricingConfigService } from '../pricing-config/service.js';
import { normalizeWarranty } from '../job-cards/billing.js';
import {
  fallbackServiceType,
  serviceChargeRate,
  type RateCardSection,
} from '../job-cards/service-type.js';

export class ServiceTypeServiceError extends Error {
  constructor(
    public readonly code: 'not-found' | 'already-resolved' | 'invalid',
    message: string,
  ) {
    super(message);
  }
}

export type ResolveInput = {
  action: 'verify' | 'change' | 'reject';
  serviceType?: string | null;
  note?: string | null;
};

export function createServiceTypeService(pool: Pool) {
  async function list(view: 'open' | 'resolved' | 'verified' | 'all') {
    const client = await pool.connect();
    try {
      return {
        requests:
          view === 'verified'
            ? []
            : await listServiceTypeRequests(client, view === 'resolved' ? 'resolved' : 'open'),
        models: view === 'verified' ? await listModelServiceTypes(client, 'verified') : [],
        openCount: await countOpenServiceTypeRequests(client),
        defaultTypeOpenCount: view === 'open' ? (await defaultTypeRequests(client)).length : 0,
        serviceTypes: ['SDA', 'MDA Standard', 'MDA Built-in', 'MDA Gas charging', 'AC'],
      };
    } finally {
      client.release();
    }
  }

  /** Open "new model" requests that only asked for the default type of the model's main group. */
  async function defaultTypeRequests(client: Parameters<typeof listServiceTypeRequests>[0]) {
    const open = await listServiceTypeRequests(client, 'open');
    return open.filter(
      (r) =>
        r.kind === 'new' &&
        fallbackServiceType(r.mainGroup) !== null &&
        fallbackServiceType(r.mainGroup) === r.requestedType,
    );
  }

  async function cleanupPreview() {
    const client = await pool.connect();
    try {
      const rows = await defaultTypeRequests(client);
      return {
        rows: rows.map((r) => ({
          id: r.id,
          modelNo: r.modelNo,
          brand: r.brand,
          mainGroup: r.mainGroup,
          groupName: r.groupName,
          requestedType: r.requestedType,
          groupDefault: fallbackServiceType(r.mainGroup),
          jobReference: r.jobReference,
        })),
        total: rows.length,
      };
    } finally {
      client.release();
    }
  }

  /** One-time clean-up: closes those requests as "default type, no review needed" (kept in History). */
  async function cleanupApply(profileId: string, requestId: string = randomUUID()) {
    return withTransaction(pool, async (client) => {
      const rows = await defaultTypeRequests(client);
      for (const r of rows) {
        await resolveServiceTypeRequest(
          client,
          r.id,
          'verified',
          profileId,
          'Default type of the main group, no review needed',
        );
      }
      await insertAuditEvent(client, {
        actorProfileId: profileId,
        action: 'service_type.close_default_requests',
        targetType: 'model_service_type',
        requestId,
        metadata: { closed: rows.length, models: rows.slice(0, 200).map((r) => r.modelNo) },
      });
      return { closed: rows.length };
    });
  }

  /**
   * Admin or Service Head decides a request. Verify keeps the type the request asked for as the model's
   * type; Change sets another type; Reject leaves the model's type as it was. Jobs already saved keep
   * their own type; only later jobs follow the model row.
   */
  async function resolve(
    id: string,
    input: ResolveInput,
    profileId: string,
    requestId: string = randomUUID(),
  ) {
    return withTransaction(pool, async (client) => {
      const request = await findServiceTypeRequest(client, id);
      if (!request) throw new ServiceTypeServiceError('not-found', 'The request was not found.');
      if (request.status !== 'open') {
        throw new ServiceTypeServiceError('already-resolved', 'This request is already resolved.');
      }
      let finalType: ServiceType | null = null;
      if (input.action === 'verify') finalType = request.requestedType;
      if (input.action === 'change') {
        if (!isServiceType(input.serviceType)) {
          throw new ServiceTypeServiceError('invalid', 'Choose the service type for this model.');
        }
        finalType = input.serviceType;
      }
      if (finalType) {
        await setModelServiceType(client, request.modelKey, finalType, profileId);
        // Other jobs of the same model that asked for the type just approved are settled too.
        await closeSiblingRequests(
          client,
          request.modelKey,
          finalType,
          request.id,
          profileId,
          'Same type approved',
        );
      }
      // A model that was only ever rejected stays as it is on file.
      await resolveServiceTypeRequest(
        client,
        id,
        input.action === 'verify' ? 'verified' : input.action === 'change' ? 'changed' : 'rejected',
        profileId,
        input.note?.trim() || null,
      );
      await insertAuditEvent(client, {
        actorProfileId: profileId,
        action: `service_type.${input.action}`,
        targetType: 'model_service_type',
        requestId,
        metadata: {
          requestId: request.id,
          modelNo: request.modelNo,
          requestedType: request.requestedType,
          masterType: request.masterType,
          finalType,
          jobReference: request.jobReference,
        },
      });
      return (await findServiceTypeRequest(client, id))!;
    });
  }

  /** The bell: what needs the person, newest first. Model reviews now; other sections add items here. */
  async function notifications(permissions: Set<string>) {
    const items: {
      id: string;
      kind: string;
      title: string;
      detail: string;
      at: Date;
      link: string;
      level: 'attention' | 'info';
    }[] = [];
    if (permissions.has('*') || permissions.has('service_types.review')) {
      const client = await pool.connect();
      try {
        const open = await listServiceTypeRequests(client, 'open');
        for (const r of open) {
          const title =
            r.kind === 'conflict'
              ? 'Conflicting service types'
              : r.kind === 'change'
                ? 'Model needs a service type review'
                : 'New model, not in the master';
          items.push({
            id: `service-type:${r.id}`,
            kind: 'service_type',
            title,
            detail: `${r.modelNo} set as ${r.requestedType}${
              r.requestedByName ? ` by ${r.requestedByName}` : ''
            }${r.jobReference ? ` (${r.jobReference})` : ''}`,
            at: r.createdAt,
            link: 'service-types',
            level: 'attention',
          });
        }
      } finally {
        client.release();
      }
    }
    if (['*', 'fleet.read', 'fleet.write'].some((code) => permissions.has(code))) {
      for (const d of (await createFleetService(pool).overview()).doNext) {
        const on = d.expiresOn
          ? ` ${new Date(`${d.expiresOn}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).replace('Sept', 'Sep')}`
          : '';
        items.push({
          id: `fleet:${d.vehicleId}:${d.text}`,
          kind: 'fleet',
          // Document badges are a day count, which does not read as a title.
          title: d.expiresOn ? 'Fleet: renewal' : `Fleet: ${d.badge.toLowerCase()}`,
          detail: `${d.text}${on}`,
          at: new Date(0),
          link: 'fleet',
          level: 'attention',
        });
      }
    }
    items.sort((a, b) => +new Date(b.at) - +new Date(a.at));
    return { count: items.filter((i) => i.level === 'attention').length, items };
  }

  /** The type on file for a model, for the job card's Service type field. */
  async function lookup(modelNo: string) {
    const client = await pool.connect();
    try {
      const found = await findModelServiceType(client, modelNo);
      return found
        ? {
            serviceType: found.serviceType,
            status: found.status,
            // An unverified row that holds only the default of its main group is not an entry to review.
            groupDefault:
              found.status === 'unverified' &&
              fallbackServiceType(found.mainGroup) === found.serviceType,
            verifiedByName: found.verifiedByName,
            verifiedAt: found.verifiedAt,
          }
        : null;
    } finally {
      client.release();
    }
  }

  // ---- Re-apply the automatic service charge to existing jobs (Admin, with a preview first) ----
  const pricing = createPricingConfigService(pool);
  type Row = {
    id: string;
    reference: string;
    modelNo: string | null;
    serviceType: string;
    warranty: string;
    oldCharge: number;
    newCharge: number;
    difference: number;
    status: 'will-change' | 'invoice-issued';
    invoiceNo: string | null;
  };

  async function scan(client: Parameters<typeof findModelServiceType>[0]) {
    const sections = ((await pricing.get('rate_card')).payload ?? []) as RateCardSection[];
    const jobs = await client.query<{
      id: string;
      reference: string;
      modelNo: string | null;
      mainGroup: string | null;
      warrantyStatus: string | null;
      finalWarrantyStatus: string | null;
      serviceType: string | null;
      serviceCharge: string;
      totalCost: string;
      portalInvoiceNo: string | null;
    }>(
      `SELECT id::text, job_card_reference AS reference, model_no AS "modelNo", main_group AS "mainGroup",
              warranty_status AS "warrantyStatus", final_warranty_status AS "finalWarrantyStatus",
              service_type AS "serviceType", COALESCE(service_charge,0) AS "serviceCharge",
              COALESCE(total_cost,0) AS "totalCost", portal_invoice_no AS "portalInvoiceNo"
         FROM service_job_cards
        WHERE job_final_status IS NULL OR job_final_status <> ALL($1::text[])
        ORDER BY id`,
      [[...jobOutcomeStatuses]],
    );
    const rows: Row[] = [];
    let unknownModel = 0;
    let noRateLine = 0;
    let unchanged = 0;
    for (const job of jobs.rows) {
      const master = await findModelServiceType(client, job.modelNo);
      const type = (job.serviceType ?? master?.serviceType ?? null) as ServiceType | null;
      if (!type) {
        unknownModel += 1;
        continue;
      }
      const warranty =
        normalizeWarranty(job.finalWarrantyStatus) ?? normalizeWarranty(job.warrantyStatus);
      const rate = serviceChargeRate(sections, type, warranty);
      if (rate === null || !warranty) {
        noRateLine += 1;
        continue;
      }
      const old = Number(job.serviceCharge);
      if (Math.abs(old - rate) < 0.005) {
        unchanged += 1;
        continue;
      }
      rows.push({
        id: job.id,
        reference: job.reference,
        modelNo: job.modelNo,
        serviceType: type,
        warranty,
        oldCharge: old,
        newCharge: rate,
        difference: Math.round((rate - old) * 100) / 100,
        status: job.portalInvoiceNo ? 'invoice-issued' : 'will-change',
        invoiceNo: job.portalInvoiceNo,
      });
    }
    const sum = (r: Row[]) => Math.round(r.reduce((t, x) => t + x.difference, 0) * 100) / 100;
    const change = rows.filter((r) => r.status === 'will-change');
    const issued = rows.filter((r) => r.status === 'invoice-issued');
    return {
      rows,
      summary: {
        willChange: change.length,
        willChangeDifference: sum(change),
        invoiceIssued: issued.length,
        invoiceIssuedDifference: sum(issued),
        unchanged,
        unknownModel,
        noRateLine,
      },
    };
  }

  async function reapplyPreview() {
    const client = await pool.connect();
    try {
      return await scan(client);
    } finally {
      client.release();
    }
  }

  /** Writes the new charge (and grand total) on every job that has no issued tax invoice. */
  async function reapplyApply(profileId: string, requestId: string = randomUUID()) {
    return withTransaction(pool, async (client) => {
      const result = await scan(client);
      const change = result.rows.filter((r) => r.status === 'will-change');
      for (const row of change) {
        await client.query(
          `UPDATE service_job_cards
              SET service_charge = $2,
                  grand_total = COALESCE(total_cost,0) + $2,
                  amount_chargeable = CASE WHEN amount_chargeable IS NOT NULL
                                           AND amount_chargeable = grand_total
                                           THEN COALESCE(total_cost,0) + $2 ELSE amount_chargeable END,
                  service_type = COALESCE(service_type, $3),
                  updated_at = now()
            WHERE id = $1::bigint AND portal_invoice_no IS NULL`,
          [row.id, row.newCharge, row.serviceType],
        );
      }
      await insertAuditEvent(client, {
        actorProfileId: profileId,
        action: 'service_type.reapply_charge',
        targetType: 'service_job_card',
        requestId,
        metadata: {
          changed: change.length,
          difference: result.summary.willChangeDifference,
          invoiceIssuedNotChanged: result.summary.invoiceIssued,
          jobs: change.slice(0, 200).map((r) => ({
            ref: r.reference,
            from: r.oldCharge,
            to: r.newCharge,
          })),
        },
      });
      return { ...result, applied: change.length };
    });
  }

  return {
    list,
    resolve,
    notifications,
    lookup,
    reapplyPreview,
    reapplyApply,
    cleanupPreview,
    cleanupApply,
  };
}

export type ServiceTypeService = ReturnType<typeof createServiceTypeService>;
