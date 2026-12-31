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
import { applyDandiMasters } from '../revenue-dashboard/pricing-logic.js';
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
    /** One delivery note shared by several salesmen: each line names its own salesman (and customer). */
    clubbed: z.boolean().default(false),
    lines: z
      .array(
        z
          .object({
            itemCode: z.string().trim().min(1).max(100),
            qty: z.number().positive().max(100000),
            type: z.enum(['CSIDI', 'CSIDO', 'CSIII']),
            salesman: z.string().trim().max(200).nullish(),
            custCode: z.string().trim().max(100).nullish(),
            customerName: z.string().trim().max(200).nullish(),
            customerType: z.enum(['B2B', 'B2C']).nullish(),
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

const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

/**
 * A clubbed note carries ONE trip charge (Installation transport, or the Delivery-only charge). It is
 * split equally across the salesmen, the last one taking the remainder, and each share is stored on
 * that salesman's first line, so each salesman's trip is ranked in his own day by the trip cap.
 * Line revenue and the job totals are not changed. Edits the lines in place.
 */
export function splitTripCharge(
  lines: {
    type: string;
    salesman?: string | null;
    transport?: number | null;
    charge?: number | null;
    tripShare?: number | null;
  }[],
): void {
  for (const line of lines) line.tripShare = null;
  const installed = round2(
    lines.filter((l) => l.type === 'CSIDI').reduce((n, l) => n + (l.transport ?? 0), 0),
  );
  const pool =
    installed > 0
      ? installed
      : round2(lines.filter((l) => l.type === 'CSIDO').reduce((n, l) => n + (l.charge ?? 0), 0));
  if (pool <= 0) return;
  const names = [...new Set(lines.map((l) => (l.salesman ?? '').trim()).filter(Boolean))].sort(
    (a, b) => a.toLowerCase().localeCompare(b.toLowerCase()),
  );
  if (!names.length) return;
  const each = round2(pool / names.length);
  let given = 0;
  names.forEach((name, index) => {
    const share = index === names.length - 1 ? round2(pool - given) : each;
    given = round2(given + share);
    const first = lines.find((l) => (l.salesman ?? '').trim() === name);
    if (first) first.tripShare = share;
  });
}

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
      const technicians = await client.query<{ name: string }>(
        `SELECT name FROM technicians WHERE active ORDER BY name`,
      );
      return {
        regions: engineMasterFromDandi(dandi).transport.map((row) => row.region),
        salesmen: salesmen.rows,
        technicians: technicians.rows.map((row) => row.name),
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
    const parties = new Map<string, Awaited<ReturnType<typeof resolveParty>>>();
    for (const line of lines) {
      // A clubbed job: the line's own salesman, customer and the channel that salesman sells under.
      let party: Awaited<ReturnType<typeof resolveParty>> | null = null;
      if (header.clubbed) {
        const key = JSON.stringify([
          line.salesman,
          line.custCode,
          line.customerName,
          line.customerType,
        ]);
        party = parties.get(key) ?? (await resolveParty(client, line));
        parties.set(key, party);
      }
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
          'Repair material (REPAIR-MATERIAL) goes on a Delivery + Installation or Installation only line, not Delivery only.',
        );
      }
      if (!isPlug && item.installable === false && line.type !== 'CSIDO') {
        throw new DiJobServiceError(
          'invalid',
          `${item.itemCode} is not installable, so it can only be Delivery only (CSIDO).`,
        );
      }
      const lineSalesman = party ? party.salesman : header.salesman;
      const lineCustomerType = party ? party.customerType : header.customerType;
      const lineCustomerName = party ? party.customerName : header.customerName;
      const rule = matchBillingRule(rules, {
        salesman: lineSalesman,
        // Billing rules match B2B branches only; a typed B2C name must never match one.
        b2bBranchSchool: lineCustomerType === 'B2C' ? null : lineCustomerName,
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
        salesChannel: rule?.billToChannel ?? (party ? party.salesChannel : header.salesChannel),
        ...(party
          ? {
              salesman: party.salesman,
              custCode: party.custCode,
              customerName: party.customerName,
              customerType: party.customerType,
            }
          : {}),
      });
    }
    return out;
  }

  /** A clubbed line's salesman (master spelling, with his channel) and customer. */
  async function resolveParty(
    client: PoolClient,
    line: DiJobSaveInput['lines'][number],
  ): Promise<{
    salesman: string;
    salesChannel: string | null;
    custCode: string | null;
    customerName: string | null;
    customerType: 'B2B' | 'B2C';
  }> {
    const typed = blankToNull(line.salesman);
    if (!typed) {
      throw new DiJobServiceError('invalid', `Choose the salesman for ${line.itemCode}.`);
    }
    const record = await findSalesmanByNameOrAlias(client, typed);
    if (!record) {
      throw new DiJobServiceError(
        'invalid',
        `Salesman ${typed} is not in the salesman list. Pick the salesman from the list, or ask an administrator to add the name under Salesmen & channels.`,
      );
    }
    const customerType = line.customerType ?? 'B2B';
    const wantedCode = blankToNull(line.custCode);
    let custCode: string | null = null;
    let customerName = blankToNull(line.customerName);
    if (customerType === 'B2B' && wantedCode) {
      const branch = await findB2bBranchByCustCode(client, wantedCode);
      if (!branch) {
        throw new DiJobServiceError(
          'invalid',
          `Customer ${wantedCode} is not in the B2B customer list. Pick the customer from the list.`,
        );
      }
      custCode = branch.custCode;
      customerName = branch.branchName;
    }
    return {
      salesman: record.name,
      salesChannel: record.salesChannel ?? null,
      custCode,
      customerName,
      customerType,
    };
  }

  /**
   * A clubbed note: one ERP delivery note shared by several salesmen. One activity for the whole
   * note; Delivery + Installation is one customer and one site (the groups differ by salesman only),
   * Delivery only / Installation only may name a different customer per salesman. The header is
   * taken from the first group so lists and the comparison still have a salesman and a customer.
   */
  async function resolveClubbed(
    client: PoolClient,
    data: DiJobSaveInput,
  ): Promise<{ header: DiJobHeaderInput; lines: DiJobSaveInput['lines'] }> {
    if (!data.lines.length) {
      throw new DiJobServiceError('invalid', 'Add at least one line to the clubbed note.');
    }
    const types = new Set(data.lines.map((line) => line.type));
    if (types.size > 1) {
      throw new DiJobServiceError(
        'invalid',
        'A clubbed note has one activity. Use the same activity on every line, or enter the note as a normal job.',
      );
    }
    const type = data.lines[0]!.type;
    let lines = data.lines;
    if (type === 'CSIDI') {
      // One customer, one site: every group gets the note's customer.
      lines = lines.map((line) => ({
        ...line,
        custCode: data.custCode ?? null,
        customerName: data.customerName ?? null,
        customerType: data.customerType,
      }));
    }
    const first = await resolveParty(client, lines[0]!);
    const salesmen = new Set<string>();
    for (const line of lines) {
      const party = await resolveParty(client, line);
      salesmen.add(party.salesman.toLowerCase());
      if (party.customerType === 'B2B' && !party.custCode) {
        throw new DiJobServiceError('invalid', `Choose the customer for ${line.itemCode}.`);
      }
      if (party.customerType === 'B2C' && !party.customerName) {
        throw new DiJobServiceError('invalid', `Enter the customer name for ${line.itemCode}.`);
      }
    }
    if (salesmen.size < 2) {
      throw new DiJobServiceError('invalid', 'This is not a clubbed note. Use the normal form.');
    }
    const base = await resolveHeader(client, {
      ...data,
      customerType: first.customerType,
      custCode: first.custCode,
      customerName: first.customerName,
      salesman: first.salesman,
    });
    return {
      header: {
        ...base,
        salesman: first.salesman,
        salesChannel: first.salesChannel,
        clubbed: true,
      },
      lines,
    };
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
      const prepared = data.clubbed
        ? await resolveClubbed(client, data)
        : { header: await resolveHeader(client, data), lines: data.lines };
      const header = prepared.header;
      const lines = await resolveLines(client, header, prepared.lines);
      const reference = await allocateDiJobReference(client, data.serviceDate);
      const job = await insertDiJob(client, reference, header, profileId);
      await replaceDiJobLines(client, job.id, lines);
      await insertAuditEvent(client, {
        actorProfileId: profileId,
        action: 'di_job.created',
        targetType: 'di_job',
        targetId: job.id,
        metadata: {
          reference,
          lines: lines.length,
          deliveryNoteRef: header.deliveryNoteRef,
          clubbed: header.clubbed ?? false,
        },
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
      const prepared = data.clubbed
        ? await resolveClubbed(client, data)
        : { header: await resolveHeader(client, data), lines: data.lines };
      const header = prepared.header;
      const lines = await resolveLines(client, header, prepared.lines);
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
      if (job.clubbed) {
        for (const line of job.lines) {
          if (!line.salesman) missing.push(`Choose the salesman for ${line.itemCode}.`);
          else if (!line.salesChannel) {
            missing.push(
              `Salesman ${line.salesman} has no sales channel. Contact the administrator to set it under Salesmen & channels.`,
            );
          }
          if (line.customerType === 'B2C' ? !line.customerName : !line.custCode) {
            missing.push(`Choose the customer for ${line.itemCode}.`);
          }
        }
        if (new Set(job.lines.map((l) => (l.salesman ?? '').toLowerCase())).size < 2) {
          missing.push('A clubbed note needs at least two salesmen.');
        }
      } else if (job.customerType === 'B2C') {
        if (!job.customerName) missing.push('Enter the customer name.');
        if (!job.customerPhone) missing.push('Enter the customer phone number.');
      } else if (!job.custCode) missing.push('Choose the customer (B2B).');
      if (job.clubbed) {
        /* the salesman is on each line */
      } else if (!job.salesman) missing.push('Choose the salesman.');
      else if (!job.salesChannel) {
        missing.push(
          `Salesman ${job.salesman} has no sales channel. Contact the administrator to set it under Salesmen & channels.`,
        );
      }
      if (!job.deliveryNoteRef) missing.push('Enter the ERP delivery note (Ref Inv).');
      if (mandatoryErp && !job.erpInvNo) missing.push('Enter the ERP Inv No.');
      if (!job.lines.length) missing.push('Add at least one line.');
      if (missing.length) {
        throw new DiJobServiceError('incomplete', 'The job cannot be completed yet.', [
          ...new Set(missing),
        ]);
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
        clubbed: job.clubbed,
      };
      const lines = await resolveLines(
        client,
        header,
        job.lines.map((line) => ({
          itemCode: line.itemCode,
          qty: line.qty,
          type: line.type,
          salesman: line.salesman,
          custCode: line.custCode,
          customerName: line.customerName,
          customerType: line.customerType,
        })),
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
      if (job.clubbed) splitTripCharge(frozen);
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
        salesmen: row.salesmen,
        clubbed: row.clubbed,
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
      const { causesOf, capNoteOf } = await differenceCauses(client, batch.id, month);
      const result = compareDandi(workbook, jobs, {
        month,
        resolveSalesman: (name) => names.get(name.trim().toLowerCase()) ?? name.trim(),
        reportingName: (channel) => reporting.get(channel.trim().toLowerCase()) ?? channel,
        causesOf,
        capNoteOf,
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
      else if (l.jobType === 'CSIII') acc.tier += delta;
      byInvoice.set(key, acc);
    }
    const sheet = await listSheetRows(client, batchId, 'CSIDI');
    const capped = new Map<string, number>();
    const capText = new Map<string, string>();
    if (sheet.length) {
      const rules = await getTransportRules(client);
      const m2 = (n: number) => n.toFixed(2);
      for (const i of computeTransport(sheet, rules).invoices) {
        if (i.notCharged <= 0) continue;
        const key = String(i.invoice).trim().toUpperCase();
        capped.set(key, i.notCharged);
        // Plain words, same wording as the Revenue Dashboard note for the invoice.
        const parts = i.shares.length
          ? i.shares.map((s) => ({
              who: s.salesperson,
              share: s.share,
              rank: s.rank,
              charged: s.charged,
            }))
          : [{ who: i.salesperson, share: i.charge, rank: i.rank, charged: i.charged }];
        const bits = parts.map((p) =>
          p.charged
            ? `${p.who}'s ${i.shares.length ? 'share' : 'trip charge'} (${m2(p.share)}) is his trip ${p.rank ?? 1} of the day and is charged.`
            : `${p.who}'s ${i.shares.length ? 'share' : 'trip charge'} (${m2(p.share)}) is his trip ${p.rank ?? '?'} of the day; a salesman is charged for his ${rules.maxTrips} highest trips a day, so ${m2(p.share)} is not charged.`,
        );
        capText.set(
          key,
          `Daily trip cap: the trip charge is ${m2(i.charge)}${i.shares.length ? `, split ${m2(i.charge / i.shares.length)} each` : ''}. ${bits.join(' ')}`,
        );
      }
    }
    const causesOf = (key: string, excelTotal: number, portalTotal: number) => {
      const acc = byInvoice.get(key.trim().toUpperCase());
      if (!acc) return [];
      const other = acc.dash - excelTotal - acc.fridge - acc.tier;
      const jobGap = portalTotal - acc.dash;
      const cap = capped.get(key.trim().toUpperCase()) ?? 0;
      // The dashboard already leaves the capped trip uncharged while the workbook charges it: that part of
      // the gap is the cap, not "other portal rules".
      const dashCap = cap > 0 && other < 0 ? Math.min(cap, -other) : 0;
      // A job entered alone ranks its trip first and charges what the workbook left uncharged.
      const jobCap = cap > 0 && jobGap > 0 ? Math.min(cap, jobGap) : 0;
      return [
        { label: 'New fridge rule', amount: acc.fridge },
        { label: 'Installation-only discount tier (portal tiers)', amount: acc.tier },
        { label: 'Other portal rules (for example older rows re-priced)', amount: other + dashCap },
        { label: 'Daily trip cap', amount: jobCap - dashCap },
        {
          label: 'Job entered differently from the delivery note (items, quantities or prices)',
          amount: jobGap - jobCap,
        },
      ];
    };
    const capNoteOf = (key: string) => capText.get(key.trim().toUpperCase()) ?? null;
    return { causesOf, capNoteOf };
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
    return hit && hit.notCharged > 0 ? hit.notCharged : undefined;
  }

  /**
   * Compare with Excel -> Create job: what the master workbook holds for one Inv/Del No, shaped for the
   * New job form to pre-fill. Nothing is saved here. Each workbook line is matched to a stock-master item
   * when one of its model codes (or its billing code) is exactly an item code; otherwise the closest
   * items are offered so the user can pick. Jobs that already carry the note are returned so the screen
   * can stop a second job being made by mistake.
   */
  async function prefillFromWorkbook(query: unknown) {
    const { invoice } = exampleQuerySchema.parse(query ?? {});
    const client = await pool.connect();
    try {
      const batch = await findActiveBatch(client, 'revenue');
      if (!batch) {
        throw new DiJobServiceError(
          'conflict',
          'No master workbook has been uploaded yet. Upload it under Revenue Dashboard first.',
        );
      }
      const rows = (await revenueDandiInvoiceLines(client, batch.id, invoice)) as (ExcelRow & {
        pricing?: { erpModels?: string | null; erpBrand?: string | null } | null;
        csoscOrderNo?: string | null;
        workbookRevenue?: number | null;
      })[];
      if (!rows.length) {
        throw new DiJobServiceError(
          'not-found',
          'The master workbook has no Delivery & Installation line for this number.',
        );
      }
      const names = await salesmanNameLookup(client);
      const lines = [];
      for (const row of rows) {
        const terms = [
          ...String(row.pricing?.erpModels ?? '')
            .split(/[,;/|]/)
            .map((t) => t.trim())
            .filter((t) => t.length >= 2),
          String(row.billingCode ?? '').trim(),
          String(row.description ?? '').trim(),
        ]
          .filter((t) => t.length >= 2)
          .slice(0, 4);
        let matched: Awaited<ReturnType<typeof searchDiItems>>[number] | null = null;
        const candidates = new Map<string, Awaited<ReturnType<typeof searchDiItems>>[number]>();
        for (const term of terms) {
          const hits = await searchDiItems(client, term, 5);
          const exact = hits.find((h) => h.itemCode.toUpperCase() === term.toUpperCase());
          if (exact) {
            matched = exact;
            break;
          }
          for (const hit of hits) candidates.set(hit.itemCode, hit);
        }
        const salesPerson = (row.salesPerson ?? '').trim();
        lines.push({
          jobType: String(row.jobType ?? '').toUpperCase(),
          description: row.description ?? null,
          billingCode: row.billingCode ?? null,
          models: row.pricing?.erpModels ?? null,
          brand: row.pricing?.erpBrand ?? null,
          qty: Number(row.qty ?? 0),
          salesman: salesPerson ? (names.get(salesPerson.toLowerCase()) ?? salesPerson) : null,
          customer: row.customer ?? null,
          custCode: row.custCode ?? null,
          workbookRevenue: Number(row.workbookRevenue ?? row.revenue ?? 0),
          item: matched,
          candidates: matched ? [] : [...candidates.values()].slice(0, 6),
        });
      }
      const first = rows[0]!;
      const existing: { id: string; reference: string; status: string }[] = [];
      for (const id of await findDiJobIdsByNote(client, invoice)) {
        const job = await findDiJob(client, id);
        if (job) existing.push({ id: job.id, reference: job.reference, status: job.status });
      }
      return {
        invoice: String(first.invDelNo ?? invoice).trim(),
        serviceDate: first.orderDate ?? null,
        customer: first.customer ?? null,
        custCode: lines.find((l) => l.custCode)?.custCode ?? null,
        csoscNo: first.csoscOrderNo ?? null,
        salesmen: [...new Set(lines.map((l) => l.salesman).filter((v): v is string => Boolean(v)))],
        workbookTotal: lines.reduce((sum, l) => sum + l.workbookRevenue, 0),
        lines,
        existing,
        workbook: { fileName: batch.fileName, uploadedAt: batch.uploadedAt },
      };
    } finally {
      client.release();
    }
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
      const rules = applyDandiMasters(rulesOfBatch(batch), dandi);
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
      const exampleMonth = (
        logicLines.find((l) => l.orderDate)?.orderDate ??
        jobInputs[0]?.job.serviceDate ??
        ''
      ).slice(0, 7);
      const why = exampleMonth ? await differenceCauses(client, batch.id, exampleMonth) : null;
      const example = buildPortalExample({
        causesOf: why?.causesOf,
        capNoteOf: why?.capNoteOf,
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
    prefillFromWorkbook,
    updateSettings,
    transportRules,
    saveTransportRules,
  };
}

export type DiJobService = ReturnType<typeof createDiJobService>;
export type { DiJobRecord };
