import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import type { DandiPricingInput } from '../../../../packages/contracts/src/index.js';
import { insertAuditEvent } from '../../../../packages/db/src/audit.js';
import {
  searchB2bBranchesForStaff,
  findB2bBranchByCustCode,
} from '../../../../packages/db/src/b2b-branches.js';
import { listActiveBillingRules } from '../../../../packages/db/src/billing-rules.js';
import { settingsMap, setSetting } from '../../../../packages/db/src/budget-variance.js';
import {
  diTransportImpact,
  getDiTransportRules,
  saveDiTransportRules,
} from '../../../../packages/db/src/di-transport-rules.js';
import {
  findDiItem,
  findDiJob,
  findDiJobIdsByNote,
  findDuplicateDeliveryNotes,
  insertDiJob,
  listDiJobs,
  markDiJobCancelled,
  markDiJobCompleted,
  markDiJobReopened,
  replaceDiJobLines,
  searchDiItems,
  updateDiJobHeader,
  type DiJobHeaderInput,
  type DiJobLineInput,
  type DiJobRecord,
  type DiJobStatus,
} from '../../../../packages/db/src/di-jobs.js';
import { allocateDiJobReference } from '../../../../packages/db/src/references.js';
import {
  channelReportingNames,
  portalDandiJobs,
  workbookDandiCauseLines,
  workbookDandiLines,
} from '../../../../packages/db/src/di-compare.js';
import {
  findActiveBatch,
  revenueDandiInvoiceLines,
} from '../../../../packages/db/src/revenue-dashboard.js';
import {
  findSalesmanByNameOrAlias,
  salesmanNameLookup,
} from '../../../../packages/db/src/salesman-aliases.js';
import { withTransaction } from '../../../../packages/db/src/transaction.js';
import { getFridgeLogic } from '../../../../packages/db/src/revenue-rate-overrides.js';
import { getTransportRules } from '../../../../packages/db/src/revenue-transport-rules.js';
import { listSheetRows } from '../../../../packages/db/src/workbook-sheets.js';
import { computeTransport } from '../revenue-dashboard/transport-rules.js';
import { matchBillingRule } from '../job-cards/billing.js';
import { compareDandi, type PortalJob, type WorkbookLine } from './compare.js';
import { buildPortalExample, type ExampleJobInput } from './example.js';
import {
  buildWorkedExample,
  rulesOfBatch,
  type LogicSummaryLine,
} from '../revenue-dashboard/logic-summary.js';
import { applyFlatRates } from '../revenue-dashboard/pricing-logic.js';
import { createPricingConfigService } from '../pricing-config/service.js';
import { engineMasterFromDandi } from './pricing-engine.js';
import { PLUG_ITEM_CODE } from '../revenue-dashboard/fridge-scenario.js';
import { createDandiPricingService, priceNoteSchema, type PricedNote } from './service.js';
import { buildTripNote, tripOfNote, type TripNote } from './trip-note.js';

export const ERP_INV_SETTING = 'dandi_erp_inv_mandatory';

export class DiJobServiceError extends Error {
  constructor(
    public readonly code: 'not-found' | 'invalid' | 'conflict' | 'incomplete' | 'forbidden',
    message: string,
    public readonly messages: string[] = [],
  ) {
    super(message);
  }
}

const blankToNull = (value: string | null | undefined): string | null => {
  const text = (value ?? '').trim();
  return text ? text : null;
};

const dateText = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the date format YYYY-MM-DD.')
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), 'Enter a real date.');

export const diJobSaveSchema = z
  .object({
    serviceDate: dateText,
    customerType: z.enum(['B2B', 'B2C']).default('B2B'),
    custCode: z.string().trim().max(100).nullish(),
    customerName: z.string().trim().max(200).nullish(),
    customerPhone: z.string().trim().max(50).nullish(),
    technicianName: z.string().trim().max(200).nullish(),
    salesman: z.string().trim().max(200).nullish(),
    region: z.string().trim().min(1).max(50),
    deliveryNoteRef: z.string().trim().max(100).nullish(),
    erpInvNo: z.string().trim().max(100).nullish(),
    csoscNo: z.string().trim().max(100).nullish(),
    notes: z.string().trim().max(1000).nullish(),
    lines: z
      .array(
        z
          .object({
            itemCode: z.string().trim().min(1).max(100),
            qty: z.number().positive().max(100000),
            type: z.enum(['CSIDI', 'CSIDO', 'CSIII']),
          })
          .strict(),
      )
      .max(200),
  })
  .strict();
export type DiJobSaveInput = z.infer<typeof diJobSaveSchema>;

export const diJobListQuerySchema = z
  .object({
    status: z.enum(['Draft', 'Completed', 'Cancelled']).optional(),
    from: dateText.optional(),
    to: dateText.optional(),
    search: z.string().trim().min(1).max(200).optional(),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    pageSize: z.coerce.number().int().min(1).max(200).default(50),
  })
  .strict();

export const diJobSettingsSchema = z.object({ erpInvMandatory: z.boolean() }).strict();

type ExcelRow = LogicSummaryLine & { salesPerson: string | null; salesChannel: string | null };

type Duplicate = { id: string; reference: string; status: DiJobStatus; serviceDate: string };

export function createDiJobService(pool: Pool) {
  const pricing = createDandiPricingService(pool);
  const pricingConfig = createPricingConfigService(pool);

  async function erpInvMandatory(client: PoolClient): Promise<boolean> {
    const settings = await settingsMap(client);
    return settings[ERP_INV_SETTING] === true;
  }

  /** Regions, salesmen with their channel, and the admin switch -- everything the form's dropdowns need. */
  async function options() {
    const dandi = (await pricingConfig.get('dandi_pricing')).payload as DandiPricingInput;
    const client = await pool.connect();
    try {
      const salesmen = await client.query<{ name: string; salesChannel: string | null }>(
        `SELECT name, sales_channel AS "salesChannel" FROM salesmen WHERE active ORDER BY name`,
      );
      return {
        regions: engineMasterFromDandi(dandi).transport.map((row) => row.region),
        salesmen: salesmen.rows,
        erpInvMandatory: await erpInvMandatory(client),
      };
    } finally {
      client.release();
    }
  }

  async function customers(query: string | undefined) {
    const client = await pool.connect();
    try {
      const found = await searchB2bBranchesForStaff(client, query);
      // The customer record may spell the salesman differently from the master; show the master name.
      const customers = [];
      for (const customer of found) {
        const record = customer.salesman
          ? await findSalesmanByNameOrAlias(client, customer.salesman)
          : null;
        customers.push({ ...customer, salesman: record?.name ?? customer.salesman });
      }
      return { customers };
    } finally {
      client.release();
    }
  }

  async function items(query: string | undefined) {
    const term = (query ?? '').trim();
    if (term.length < 2) return { items: [] };
    const client = await pool.connect();
    try {
      return { items: await searchDiItems(client, term, 20) };
    } finally {
      client.release();
    }
  }

  const priceContextSchema = z.object({
    serviceDate: z.string().trim().max(10).nullish(),
    salesman: z.string().trim().max(200).nullish(),
    deliveryNoteRef: z.string().trim().max(100).nullish(),
    jobId: z.union([z.string(), z.number()]).nullish(),
  });

  /**
   * Prices the note. When the screen also sends the service date and salesman, the answer carries a
   * daily trip cap note (display only): where this note's transport would rank among that salesperson's
   * completed notes of the day. The figures themselves are not changed.
   */
  async function price(input: unknown): Promise<PricedNote & { tripNote: TripNote | null }> {
    const raw = (input ?? {}) as Record<string, unknown>;
    const { serviceDate, salesman, deliveryNoteRef, jobId, ...noteInput } = raw;
    const context = priceContextSchema.parse({ serviceDate, salesman, deliveryNoteRef, jobId });
    const note = priceNoteSchema.parse(noteInput);
    const priced = await pricing.price(note);
    let tripNote: TripNote | null = null;
    if (context.serviceDate && context.salesman && priced.lines.length === note.lines.length) {
      const client = await pool.connect();
      try {
        const rules = await getDiTransportRules(client);
        const mine = tripOfNote(
          note.lines.map((line, i) => ({
            type: line.type,
            qty: line.qty,
            transport: priced.lines[i]!.transport ?? 0,
            charge: priced.lines[i]!.charge ?? 0,
          })),
          rules,
        );
        if (mine.capped) {
          const others = await client.query<{
            reference: string;
            deliveryNoteRef: string | null;
            charge: string;
          }>(
            `SELECT d.reference, c.delivery_note_ref AS "deliveryNoteRef", c.trip_charge::text AS charge
               FROM di_job_trip_cap c JOIN di_jobs d ON d.id = c.job_id
              WHERE c.capped AND c.service_date = $1::date
                AND lower(btrim(COALESCE(c.salesman, ''))) = lower(btrim($2))
                AND ($3::bigint IS NULL OR c.job_id <> $3::bigint)`,
            [
              context.serviceDate,
              context.salesman,
              context.jobId == null ? null : String(context.jobId),
            ],
          );
          tripNote = buildTripNote(
            { ...mine, deliveryNoteRef: context.deliveryNoteRef ?? null },
            others.rows.map((r) => ({
              reference: r.reference,
              deliveryNoteRef: r.deliveryNoteRef,
              charge: Number(r.charge),
            })),
            rules.maxTrips,
          );
        }
      } finally {
        client.release();
      }
    }
    return { ...priced, tripNote };
  }

  /** Customer (from the B2B master), salesman (master spelling) and the channel the salesman sells under. */
  async function resolveHeader(
    client: PoolClient,
    data: DiJobSaveInput,
  ): Promise<DiJobHeaderInput> {
    let custCode: string | null = null;
    let customerName: string | null = null;
    let customerPhone: string | null = null;
    let branchSalesman: string | null = null;
    const wantedCode = blankToNull(data.custCode);
    if (data.customerType === 'B2C') {
      // A person: the typed name and phone; no B2B customer list lookup.
      customerName = blankToNull(data.customerName);
      customerPhone = blankToNull(data.customerPhone);
    } else if (wantedCode) {
      const branch = await findB2bBranchByCustCode(client, wantedCode);
      if (!branch) {
        throw new DiJobServiceError(
          'invalid',
          `Customer ${wantedCode} is not in the B2B customer list. Pick the customer from the list.`,
        );
      }
      custCode = branch.custCode;
      customerName = branch.branchName;
      branchSalesman = branch.salesman ?? null;
    }
    // The salesman defaults from the customer; the user can change it.
    const typedSalesman = blankToNull(data.salesman) ?? branchSalesman;
    let salesman = typedSalesman;
    let salesChannel: string | null = null;
    if (typedSalesman) {
      const record = await findSalesmanByNameOrAlias(client, typedSalesman);
      if (record) {
        salesman = record.name;
        salesChannel = record.salesChannel ?? null;
      }
    }
    return {
      serviceDate: data.serviceDate,
      customerType: data.customerType,
      custCode,
      customerName,
      customerPhone,
      technicianName: blankToNull(data.technicianName),
      salesman,
      salesChannel,
      region: data.region,
      deliveryNoteRef: blankToNull(data.deliveryNoteRef),
      erpInvNo: blankToNull(data.erpInvNo),
      csoscNo: blankToNull(data.csoscNo),
      notes: blankToNull(data.notes),
    };
  }

  /**
   * Copies the item facts and the category mapping result onto each line and
   * decides the line's sales channel: the channel of the salesman, unless a
   * billing rule (salesman + brand, for example) names another one.
   */
  async function resolveLines(
    client: PoolClient,
    header: DiJobHeaderInput,
    lines: DiJobSaveInput['lines'],
  ): Promise<DiJobLineInput[]> {
    const rules = await listActiveBillingRules(client);
    const out: DiJobLineInput[] = [];
    for (const line of lines) {
      const item = await findDiItem(client, line.itemCode);
      if (!item) {
        throw new DiJobServiceError(
          'invalid',
          `Item ${line.itemCode} is not in the stock master. Pick the item from the list.`,
        );
      }
      const isPlug = item.itemCode.trim().toUpperCase() === PLUG_ITEM_CODE;
      if (isPlug && line.type === 'CSIDO') {
        throw new DiJobServiceError(
          'invalid',
          'A 13A/15A plug (REPAIR-MATERIAL) goes on a Delivery + Installation or Installation only line, not Delivery only.',
        );
      }
      if (!isPlug && item.installable === false && line.type !== 'CSIDO') {
        throw new DiJobServiceError(
          'invalid',
          `${item.itemCode} is not installable, so it can only be Delivery only (CSIDO).`,
        );
      }
      const rule = matchBillingRule(rules, {
        salesman: header.salesman,
        // Billing rules match B2B branches only; a typed B2C name must never match one.
        b2bBranchSchool: header.customerType === 'B2C' ? null : header.customerName,
        brand: item.brand,
      });
      out.push({
        itemCode: item.itemCode,
        itemDesc: item.itemDesc,
        brand: item.brand,
        mainGroup: item.mainGroup,
        groupName: item.groupName,
        subGroup: item.subGroup,
        qty: line.qty,
        type: line.type,
        installable: item.installable,
        pricingCategory: item.pricingCategory,
        salesChannel: rule?.billToChannel ?? header.salesChannel,
      });
    }
    return out;
  }

  async function withDuplicates(client: PoolClient, id: string) {
    const job = await findDiJob(client, id);
    if (!job) throw new DiJobServiceError('not-found', 'Delivery & installation job not found.');
    const duplicates: Duplicate[] = job.deliveryNoteRef
      ? await findDuplicateDeliveryNotes(client, job.deliveryNoteRef, id)
      : [];
    return { job, duplicates };
  }

  async function list(query: unknown) {
    const filters = diJobListQuerySchema.parse(query ?? {});
    const client = await pool.connect();
    try {
      const result = await listDiJobs(client, filters);
      return { ...result, page: filters.page, pageSize: filters.pageSize };
    } finally {
      client.release();
    }
  }

  async function get(id: string) {
    const client = await pool.connect();
    try {
      return await withDuplicates(client, id);
    } finally {
      client.release();
    }
  }

  async function create(input: unknown, profileId: string, requestId: string = randomUUID()) {
    const data = diJobSaveSchema.parse(input);
    return withTransaction(pool, async (client) => {
      const header = await resolveHeader(client, data);
      const lines = await resolveLines(client, header, data.lines);
      const reference = await allocateDiJobReference(client, data.serviceDate);
      const job = await insertDiJob(client, reference, header, profileId);
      await replaceDiJobLines(client, job.id, lines);
      await insertAuditEvent(client, {
        actorProfileId: profileId,
        action: 'di_job.created',
        targetType: 'di_job',
        targetId: job.id,
        metadata: { reference, lines: lines.length, deliveryNoteRef: header.deliveryNoteRef },
        requestId,
      });
      return withDuplicates(client, job.id);
    });
  }

  async function update(
    id: string,
    input: unknown,
    profileId: string,
    requestId: string = randomUUID(),
  ) {
    const data = diJobSaveSchema.parse(input);
    return withTransaction(pool, async (client) => {
      const existing = await findDiJob(client, id, { lock: true });
      if (!existing)
        throw new DiJobServiceError('not-found', 'Delivery & installation job not found.');
      if (existing.status !== 'Draft') {
        throw new DiJobServiceError(
          'conflict',
          `${existing.reference} is ${existing.status}; only a Draft can be edited. Ask an administrator to reopen it.`,
        );
      }
      const header = await resolveHeader(client, data);
      const lines = await resolveLines(client, header, data.lines);
      await updateDiJobHeader(client, id, header, profileId);
      await replaceDiJobLines(client, id, lines);
      await insertAuditEvent(client, {
        actorProfileId: profileId,
        action: 'di_job.updated',
        targetType: 'di_job',
        targetId: id,
        metadata: { reference: existing.reference, lines: lines.length },
        requestId,
      });
      return withDuplicates(client, id);
    });
  }

  /**
   * Completing is the only point where a job becomes revenue: every required
   * field must be there, the price must be free of errors, and the figures are
   * frozen on the job and its lines.
   */
  async function complete(id: string, profileId: string, requestId: string = randomUUID()) {
    return withTransaction(pool, async (client) => {
      const mandatoryErp = await erpInvMandatory(client);
      const job = await findDiJob(client, id, { lock: true });
      if (!job) throw new DiJobServiceError('not-found', 'Delivery & installation job not found.');
      if (job.status !== 'Draft') {
        throw new DiJobServiceError('conflict', `${job.reference} is already ${job.status}.`);
      }
      const missing: string[] = [];
      if (job.customerType === 'B2C') {
        if (!job.customerName) missing.push('Enter the customer name.');
        if (!job.customerPhone) missing.push('Enter the customer phone number.');
      } else if (!job.custCode) missing.push('Choose the customer (B2B).');
      if (!job.salesman) missing.push('Choose the salesman.');
      else if (!job.salesChannel) {
        missing.push(
          `Salesman ${job.salesman} has no sales channel. Contact the administrator to set it under Salesmen & channels.`,
        );
      }
      if (!job.deliveryNoteRef) missing.push('Enter the ERP delivery note (Ref Inv).');
      if (mandatoryErp && !job.erpInvNo) missing.push('Enter the ERP Inv No.');
      if (!job.lines.length) missing.push('Add at least one line.');
      if (missing.length) {
        throw new DiJobServiceError('incomplete', 'The job cannot be completed yet.', missing);
      }

      // Refresh the item facts and channels from the masters, then price.
      const header: DiJobHeaderInput = {
        serviceDate: job.serviceDate,
        customerType: job.customerType,
        custCode: job.custCode,
        customerName: job.customerName,
        customerPhone: job.customerPhone,
        technicianName: job.technicianName,
        salesman: job.salesman,
        salesChannel: job.salesChannel,
        region: job.region,
        deliveryNoteRef: job.deliveryNoteRef,
        erpInvNo: job.erpInvNo,
        csoscNo: job.csoscNo,
        notes: job.notes,
      };
      const lines = await resolveLines(
        client,
        header,
        job.lines.map((line) => ({ itemCode: line.itemCode, qty: line.qty, type: line.type })),
      );
      const priced = await pricing.price({
        region: job.region,
        lines: lines.map((line) => ({ itemCode: line.itemCode, qty: line.qty, type: line.type })),
      });
      if (!priced.ok) {
        throw new DiJobServiceError(
          'incomplete',
          'The price has errors, so the job cannot be completed.',
          priced.issues.filter((issue) => issue.level === 'error').map((issue) => issue.message),
        );
      }
      const frozen = lines.map((line, i) => {
        const result = priced.lines[i]!;
        return {
          ...line,
          rateKind: result.rateKind,
          baseRate: result.baseRate,
          discountTier: result.discountTier,
          discountRate: result.discountRate,
          netRate: result.netRate,
          labour: result.labour,
          transport: result.transport,
          charge: result.charge,
          revenue: result.revenue,
          rateNote: result.note,
        };
      });
      await replaceDiJobLines(client, id, frozen);
      await markDiJobCompleted(
        client,
        id,
        {
          totalCsidi: priced.totals.CSIDI,
          totalCsido: priced.totals.CSIDO,
          totalCsiii: priced.totals.CSIII,
          totalRevenue: priced.totals.total,
        },
        profileId,
      );
      await insertAuditEvent(client, {
        actorProfileId: profileId,
        action: 'di_job.completed',
        targetType: 'di_job',
        targetId: id,
        metadata: { reference: job.reference, totals: priced.totals },
        requestId,
      });
      return {
        ...(await withDuplicates(client, id)),
        warnings: priced.issues.filter((issue) => issue.level === 'warning'),
      };
    });
  }

  /** A Draft can be cancelled by whoever enters jobs; cancelling a Completed job removes revenue, so it needs the reopen right. */
  async function cancel(
    id: string,
    profileId: string,
    canReopen: boolean,
    requestId: string = randomUUID(),
  ) {
    return withTransaction(pool, async (client) => {
      const job = await findDiJob(client, id, { lock: true });
      if (!job) throw new DiJobServiceError('not-found', 'Delivery & installation job not found.');
      if (job.status === 'Cancelled') {
        throw new DiJobServiceError('conflict', `${job.reference} is already Cancelled.`);
      }
      if (job.status === 'Completed' && !canReopen) {
        throw new DiJobServiceError(
          'forbidden',
          `${job.reference} is Completed. Only an administrator can cancel a completed job.`,
        );
      }
      await markDiJobCancelled(client, id, profileId);
      await insertAuditEvent(client, {
        actorProfileId: profileId,
        action: 'di_job.cancelled',
        targetType: 'di_job',
        targetId: id,
        metadata: { reference: job.reference, wasStatus: job.status },
        requestId,
      });
      return withDuplicates(client, id);
    });
  }

  async function reopen(id: string, profileId: string, requestId: string = randomUUID()) {
    return withTransaction(pool, async (client) => {
      const job = await findDiJob(client, id, { lock: true });
      if (!job) throw new DiJobServiceError('not-found', 'Delivery & installation job not found.');
      if (job.status === 'Draft') {
        throw new DiJobServiceError('conflict', `${job.reference} is already a Draft.`);
      }
      await markDiJobReopened(client, id, profileId);
      await insertAuditEvent(client, {
        actorProfileId: profileId,
        action: 'di_job.reopened',
        targetType: 'di_job',
        targetId: id,
        metadata: {
          reference: job.reference,
          wasStatus: job.status,
          frozenTotal: job.totalRevenue,
        },
        requestId,
      });
      return withDuplicates(client, id);
    });
  }

  const compareQuerySchema = z
    .object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) })
    .strict();

  /** Workbook lines of one month against the Completed portal jobs: what matches and what does not. */
  async function compare(query: unknown) {
    const { month } = compareQuerySchema.parse(query ?? {});
    const client = await pool.connect();
    try {
      const batch = await findActiveBatch(client, 'revenue');
      if (!batch) {
        throw new DiJobServiceError(
          'conflict',
          'No master workbook has been uploaded yet. Upload it under Revenue Dashboard first.',
        );
      }
      const workbook: WorkbookLine[] = await workbookDandiLines(client, batch.id, month);
      const keys = [
        ...new Set(workbook.map((l) => (l.invDelNo ?? '').trim().toUpperCase()).filter(Boolean)),
      ];
      const rows = await portalDandiJobs(client, month, keys);
      const jobs: PortalJob[] = rows.map((row) => ({
        id: row.id,
        reference: row.reference,
        serviceDate: row.serviceDate,
        customerName: row.customerName,
        salesman: row.salesman,
        deliveryNoteRef: row.deliveryNoteRef,
        erpInvNo: row.erpInvNo,
        channels: row.channels,
        types: {
          CSIDI: { qty: row.csidiQty, revenue: row.csidiRevenue },
          CSIDO: { qty: row.csidoQty, revenue: row.csidoRevenue },
          CSIII: { qty: row.csiiiQty, revenue: row.csiiiRevenue },
        },
      }));
      const names = await salesmanNameLookup(client);
      const reporting = await channelReportingNames(client);
      const causesOf = await differenceCauses(client, batch.id, month);
      const result = compareDandi(workbook, jobs, {
        month,
        resolveSalesman: (name) => names.get(name.trim().toLowerCase()) ?? name.trim(),
        reportingName: (channel) => reporting.get(channel.trim().toLowerCase()) ?? channel,
        causesOf,
      });
      return {
        ...result,
        workbook: { fileName: batch.fileName, uploadedAt: batch.uploadedAt },
      };
    } finally {
      client.release();
    }
  }

  /**
   * Why a differing delivery note differs from the workbook (portal minus Excel), by cause. The dashboard's own
   * figure for the note, next to the workbook's, gives the portal rules (fridge rule, installation-only invoice
   * tier, anything else); the job's figure against the dashboard's gives the rest: the daily trip cap (the
   * workbook leaves a trip uncharged, the job charges it) and anything entered differently on the job.
   */
  async function differenceCauses(client: PoolClient, batchId: string, month: string) {
    const lines = await workbookDandiCauseLines(client, batchId, month);
    const tierBasis = (await getFridgeLogic(client)).installTierBasis;
    const isFridge = (category: string | null) =>
      /FRIDGE|REFRIGERATOR|FREEZER/i.test(category ?? '');
    type Acc = { dash: number; fridge: number; tier: number };
    const byInvoice = new Map<string, Acc>();
    for (const l of lines) {
      const key = (l.invDelNo ?? '').trim().toUpperCase();
      if (!key) continue;
      const acc = byInvoice.get(key) ?? { dash: 0, fridge: 0, tier: 0 };
      const delta = l.portal - l.workbook;
      acc.dash += l.portal;
      if (isFridge(l.category)) acc.fridge += delta;
      else if (l.jobType === 'CSIII' && tierBasis === 'invoice') acc.tier += delta;
      byInvoice.set(key, acc);
    }
    const sheet = await listSheetRows(client, batchId, 'CSIDI');
    const capped = new Map<string, number>();
    if (sheet.length) {
      const rules = await getTransportRules(client);
      for (const i of computeTransport(sheet, rules).invoices)
        if (!i.charged && i.charge > 0)
          capped.set(String(i.invoice).trim().toUpperCase(), i.charge);
    }
    return (key: string, excelTotal: number, portalTotal: number) => {
      const acc = byInvoice.get(key.trim().toUpperCase());
      if (!acc) return [];
      const other = acc.dash - excelTotal - acc.fridge - acc.tier;
      const jobGap = portalTotal - acc.dash;
      const cap = capped.get(key.trim().toUpperCase()) ?? 0;
      const capAmount = cap > 0 && jobGap > 0 ? Math.min(cap, jobGap) : 0;
      return [
        { label: 'New fridge rule', amount: acc.fridge },
        { label: 'Installation-only invoice tier', amount: acc.tier },
        { label: 'Other portal rules (for example older rows re-priced)', amount: other },
        {
          label: 'Daily trip cap (the workbook leaves the trip uncharged, the job charges it)',
          amount: capAmount,
        },
        {
          label: 'Job entered differently from the delivery note (items, quantities or prices)',
          amount: jobGap - capAmount,
        },
      ];
    };
  }

  /** The transport charge the daily trip cap left uncharged on this invoice, if it did (same rule as the Revenue Dashboard). */
  async function cappedTripCharge(
    client: PoolClient,
    batchId: string,
    invoice: string,
  ): Promise<number | undefined> {
    const sheet = await listSheetRows(client, batchId, 'CSIDI');
    if (!sheet.length) return undefined;
    const rules = await getTransportRules(client);
    const hit = computeTransport(sheet, rules).invoices.find(
      (i) => String(i.invoice).trim().toUpperCase() === invoice.trim().toUpperCase(),
    );
    return hit && !hit.charged && hit.charge > 0 ? hit.charge : undefined;
  }

  const exampleQuerySchema = z.object({ invoice: z.string().trim().min(1).max(100) }).strict();

  /**
   * Worked example for one invoice / delivery note: how the master workbook priced
   * its Delivery & Installation lines (the same reading as the Logic tab of the
   * Service Revenue Dashboard), how the portal job(s) with that note are priced,
   * and the comparison, so a user can check every figure by hand.
   */
  async function workedExample(query: unknown) {
    const { invoice } = exampleQuerySchema.parse(query ?? {});
    const dandi = (await pricingConfig.get('dandi_pricing')).payload as DandiPricingInput;
    const client = await pool.connect();
    try {
      const batch = await findActiveBatch(client, 'revenue');
      if (!batch) {
        throw new DiJobServiceError(
          'conflict',
          'No master workbook has been uploaded yet. Upload it under Revenue Dashboard first.',
        );
      }
      const rows = (await revenueDandiInvoiceLines(client, batch.id, invoice)) as ExcelRow[];
      // The Excel side is the master workbook's own figure, not the portal's recalculated revenue.
      const logicLines: ExcelRow[] = rows.map((l) => ({
        ...l,
        qty: Number(l.qty ?? 0),
        unitPrice: Number(l.unitPrice ?? 0),
        revenue: Number((l as { workbookRevenue?: unknown }).workbookRevenue ?? l.revenue ?? 0),
        originalJobValue: Number(l.originalJobValue ?? 0),
      }));
      const rules = applyFlatRates(rulesOfBatch(batch), dandi.flatRates);
      const excel = logicLines.length
        ? buildWorkedExample(
            rules,
            logicLines[0]!.invDelNo ?? invoice,
            logicLines,
            await cappedTripCharge(client, batch.id, String(logicLines[0]!.invDelNo ?? invoice)),
          )
        : null;

      const jobInputs: ExampleJobInput[] = [];
      for (const id of await findDiJobIdsByNote(client, invoice)) {
        const job = await findDiJob(client, id);
        if (!job) continue;
        // A Draft has no frozen figures yet: price it as if it were completed now.
        const live =
          job.status === 'Draft' && job.lines.length
            ? await pricing.price({
                region: job.region,
                lines: job.lines.map((line) => ({
                  itemCode: line.itemCode,
                  qty: line.qty,
                  type: line.type,
                })),
              })
            : null;
        jobInputs.push({ job, live });
      }

      const names = await salesmanNameLookup(client);
      const reporting = await channelReportingNames(client);
      const example = buildPortalExample({
        invoice,
        excel,
        workbookLines: logicLines.map((l) => ({
          jobType: l.jobType,
          invDelNo: l.invDelNo,
          customer: l.customer,
          salesPerson: l.salesPerson,
          salesChannel: l.salesChannel,
          orderDate: l.orderDate,
          qty: l.qty,
          revenue: l.revenue,
        })),
        jobs: jobInputs,
        resolveSalesman: (name) => names.get(name.trim().toLowerCase()) ?? name.trim(),
        reportingName: (channel) => reporting.get(channel.trim().toLowerCase()) ?? channel,
      });
      return { ...example, workbook: { fileName: batch.fileName, uploadedAt: batch.uploadedAt } };
    } finally {
      client.release();
    }
  }

  async function updateSettings(
    input: unknown,
    profileId: string,
    requestId: string = randomUUID(),
  ) {
    const data = diJobSettingsSchema.parse(input);
    return withTransaction(pool, async (client) => {
      await setSetting(client, ERP_INV_SETTING, data.erpInvMandatory, profileId);
      await insertAuditEvent(client, {
        actorProfileId: profileId,
        action: 'di_job.settings_changed',
        targetType: 'revenue_settings',
        metadata: { key: ERP_INV_SETTING, erpInvMandatory: data.erpInvMandatory },
        requestId,
      });
      return { erpInvMandatory: data.erpInvMandatory };
    });
  }

  const transportRulesSchema = z.object({
    dailyCap: z.boolean(),
    deliveryOnlyCap: z.boolean(),
    mixedInvoiceTransport: z.boolean(),
    maxTrips: z.number().int().min(1).max(10).optional(),
  });

  /** The Delivery & Installation transport rules and what they do to the Completed jobs. */
  async function transportRules() {
    const client = await pool.connect();
    try {
      const stored = await getDiTransportRules(client);
      const { updatedAt, updatedByName, ...rules } = stored;
      return { rules, updatedAt, updatedByName, impact: await diTransportImpact(client) };
    } finally {
      client.release();
    }
  }

  async function saveTransportRules(
    input: unknown,
    profileId: string,
    requestId: string = randomUUID(),
  ) {
    const data = transportRulesSchema.parse(input);
    await withTransaction(pool, async (client) => {
      const current = await getDiTransportRules(client);
      const next = {
        dailyCap: data.dailyCap,
        deliveryOnlyCap: data.dailyCap && data.deliveryOnlyCap,
        mixedInvoiceTransport: data.mixedInvoiceTransport,
        maxTrips: data.maxTrips ?? current.maxTrips,
      };
      await saveDiTransportRules(client, next, profileId);
      await insertAuditEvent(client, {
        actorProfileId: profileId,
        action: 'di_job.transport_rules_changed',
        targetType: 'di_transport_rules',
        targetId: '1',
        metadata: { ...next },
        requestId,
      });
    });
    return transportRules();
  }

  return {
    options,
    customers,
    items,
    price,
    list,
    get,
    create,
    update,
    complete,
    cancel,
    reopen,
    compare,
    workedExample,
    updateSettings,
    transportRules,
    saveTransportRules,
  };
}

export type DiJobService = ReturnType<typeof createDiJobService>;
export type { DiJobRecord };
