import type { PoolClient } from 'pg';

// Modification #420: job-first quotations and the old-quotation link clean-up.

export type LinkLogRow = {
  id: string;
  occurredAt: string;
  actorName: string;
  action: 'link' | 'unlink' | 'mark_no_job' | 'switch_on' | 'switch_off';
  quotationId: string | null;
  quotationReference: string | null;
  jobCardId: string | null;
  jobCardReference: string | null;
  note: string | null;
};

export type LinkedJob = {
  jobCardId: string;
  jobCardReference: string;
  jobFinalStatus: string;
  warrantyStatus: string | null;
  itemDescription: string | null;
  modelNo: string | null;
  linkKind: 'new' | 'old' | 'unit';
  linkedBy: string | null;
  linkedAt: string | null;
  note: string | null;
};

export async function readLinkingSwitch(client: PoolClient) {
  const result = await client.query<{
    enabled: boolean;
    updatedAt: string;
    updatedBy: string | null;
  }>(
    `SELECT s.linking_enabled AS enabled, s.updated_at::text AS "updatedAt",
            (SELECT display_name FROM profiles p WHERE p.id = s.updated_by) AS "updatedBy"
       FROM quotation_link_settings s WHERE s.id = 1`,
  );
  return result.rows[0] ?? { enabled: true, updatedAt: new Date().toISOString(), updatedBy: null };
}

export async function writeLinkingSwitch(client: PoolClient, enabled: boolean, profileId: string) {
  await client.query(
    `UPDATE quotation_link_settings SET linking_enabled = $1, updated_by = $2, updated_at = now() WHERE id = 1`,
    [enabled, profileId],
  );
}

export async function insertLinkLog(
  client: PoolClient,
  row: {
    profileId: string | null;
    actorName: string;
    action: LinkLogRow['action'];
    quotationId?: string | null;
    quotationReference?: string | null;
    jobCardId?: string | null;
    jobCardReference?: string | null;
    note?: string | null;
  },
) {
  await client.query(
    `INSERT INTO quotation_link_log
       (profile_id, actor_name, action, quotation_id, quotation_reference, job_card_id, job_card_reference, note)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      row.profileId,
      row.actorName,
      row.action,
      row.quotationId ?? null,
      row.quotationReference ?? null,
      row.jobCardId ?? null,
      row.jobCardReference ?? null,
      row.note ?? null,
    ],
  );
}

export async function listLinkLog(
  client: PoolClient,
  filter: { actions?: LinkLogRow['action'][]; quotationId?: string; limit?: number },
): Promise<LinkLogRow[]> {
  const where: string[] = [];
  const values: unknown[] = [];
  if (filter.actions?.length) {
    values.push(filter.actions);
    where.push(`action = ANY($${values.length})`);
  }
  if (filter.quotationId) {
    values.push(filter.quotationId);
    where.push(`quotation_id = $${values.length}`);
  }
  values.push(filter.limit ?? 100);
  const result = await client.query<LinkLogRow>(
    `SELECT id::text, occurred_at::text AS "occurredAt", actor_name AS "actorName", action,
            quotation_id::text AS "quotationId", quotation_reference AS "quotationReference",
            job_card_id::text AS "jobCardId", job_card_reference AS "jobCardReference", note
       FROM quotation_link_log
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY occurred_at DESC, id DESC LIMIT $${values.length}`,
    values,
  );
  return result.rows;
}

/** Quotation counts for the clean-up: not linked, linked, and marked as an old record with no job. */
export async function countQuotationLinkState(client: PoolClient) {
  const result = await client.query<{ notLinked: number; linked: number; noJob: number }>(
    `WITH q AS (
       SELECT quotations.id, quotations.no_job_old_record,
              (EXISTS (SELECT 1 FROM job_card_quotation_links l WHERE l.quotation_id = quotations.id)
               OR EXISTS (SELECT 1 FROM service_job_cards j WHERE j.quotation_id = quotations.id)) AS has_job
         FROM quotations)
     SELECT count(*) FILTER (WHERE NOT has_job AND NOT no_job_old_record)::int AS "notLinked",
            count(*) FILTER (WHERE has_job)::int AS linked,
            count(*) FILTER (WHERE NOT has_job AND no_job_old_record)::int AS "noJob"
       FROM q`,
  );
  return result.rows[0] ?? { notLinked: 0, linked: 0, noJob: 0 };
}

/** Link state of many quotations at once, for the list's "Job cards" column. */
export async function linkStateForQuotations(client: PoolClient, quotationIds: string[]) {
  if (!quotationIds.length) return new Map<string, { jobs: LinkedJob[]; noJob: boolean }>();
  const jobs = await client.query<LinkedJob & { quotationId: string }>(
    `SELECT l.quotation_id::text AS "quotationId", j.id::text AS "jobCardId",
            j.job_card_reference AS "jobCardReference", j.job_final_status AS "jobFinalStatus",
            j.warranty_status AS "warrantyStatus", j.item_description AS "itemDescription",
            j.model_no AS "modelNo", l.link_kind AS "linkKind",
            (SELECT display_name FROM profiles p WHERE p.id = l.created_by) AS "linkedBy",
            l.created_at::text AS "linkedAt", l.note
       FROM job_card_quotation_links l JOIN service_job_cards j ON j.id = l.job_card_id
      WHERE l.quotation_id = ANY($1::bigint[])
     UNION ALL
     SELECT j.quotation_id::text, j.id::text, j.job_card_reference, j.job_final_status,
            j.warranty_status, j.item_description, j.model_no, 'unit',
            NULL, j.created_at::text, NULL
       FROM service_job_cards j WHERE j.quotation_id = ANY($1::bigint[])
      ORDER BY "jobCardReference"`,
    [quotationIds],
  );
  const flags = await client.query<{ id: string; noJob: boolean }>(
    `SELECT id::text, no_job_old_record AS "noJob" FROM quotations WHERE id = ANY($1::bigint[])`,
    [quotationIds],
  );
  const map = new Map<string, { jobs: LinkedJob[]; noJob: boolean }>();
  for (const f of flags.rows) map.set(f.id, { jobs: [], noJob: f.noJob });
  for (const row of jobs.rows) {
    const { quotationId, ...job } = row;
    map.get(quotationId)?.jobs.push(job);
  }
  return map;
}

export type PickJob = {
  id: string;
  jobCardReference: string;
  customerName: string | null;
  customerType: string | null;
  b2bBranchSchool: string | null;
  customerContact: string | null;
  itemDescription: string | null;
  modelNo: string | null;
  jobFinalStatus: string;
  warrantyStatus: string | null;
  openDays: number;
  quotationReference: string | null;
  complaint: string | null;
  technicianName: string | null;
  brand: string | null;
  serialNo: string | null;
  finalStatus: string | null;
};

/** Open job cards the pick list may show. Final / BER / Repair Completed / Rejected / Cancelled are never offered. */
export async function listPickableJobs(client: PoolClient, search: string): Promise<PickJob[]> {
  const params: unknown[] = [];
  let like = '';
  if (search.trim()) {
    params.push(`%${search.trim()}%`);
    like = `AND (j.job_card_reference ILIKE $1 OR j.customer_name ILIKE $1 OR j.customer_contact ILIKE $1
                 OR j.model_no ILIKE $1 OR j.serial_no ILIKE $1)`;
  }
  const result = await client.query<PickJob>(
    `SELECT j.id::text, j.job_card_reference AS "jobCardReference", j.customer_name AS "customerName",
            j.customer_type AS "customerType", j.b2b_branch_school AS "b2bBranchSchool",
            j.customer_contact AS "customerContact", j.item_description AS "itemDescription",
            j.model_no AS "modelNo", j.job_final_status AS "jobFinalStatus",
            j.warranty_status AS "warrantyStatus", j.complaint, j.technician_name AS "technicianName",
            j.brand, j.serial_no AS "serialNo", j.final_status AS "finalStatus",
            GREATEST((CURRENT_DATE - j.created_at::date), 0)::int AS "openDays",
            (SELECT q.quotation_reference FROM quotations q
              WHERE q.id = j.quotation_id
                 OR q.id = (SELECT l.quotation_id FROM job_card_quotation_links l WHERE l.job_card_id = j.id)
              LIMIT 1) AS "quotationReference"
       FROM service_job_cards j
      WHERE j.final_status IS NULL
        AND j.job_final_status NOT IN ('BER', 'Repair Completed', 'Rejected', 'Cancelled', 'Delivered')
        ${like}
      ORDER BY j.created_at DESC, j.id DESC
      LIMIT 300`,
    params,
  );
  return result.rows;
}

/** What decides each job's Rate card service charge. The stock master fills a missing main group. */
export async function listJobsForCharge(client: PoolClient, jobCardIds: string[]) {
  const result = await client.query<{
    id: string;
    jobCardReference: string;
    modelNo: string | null;
    mainGroup: string | null;
    serviceType: string | null;
  }>(
    `SELECT j.id::text, j.job_card_reference AS "jobCardReference", j.model_no AS "modelNo",
            COALESCE(NULLIF(TRIM(j.main_group), ''),
                     (SELECT s.main_group FROM stock_master s
                       WHERE upper(s.item_code) = upper(TRIM(j.model_no)) LIMIT 1)) AS "mainGroup",
            j.service_type AS "serviceType"
       FROM service_job_cards j WHERE j.id = ANY($1::bigint[])`,
    [jobCardIds],
  );
  return result.rows;
}

export async function findJobForLink(client: PoolClient, jobCardId: string, forUpdate = false) {
  const result = await client.query<{
    id: string;
    jobCardReference: string;
    customerName: string | null;
    customerType: string | null;
    b2bBranchSchool: string | null;
    customerContact: string | null;
    itemDescription: string | null;
    modelNo: string | null;
    jobFinalStatus: string;
    warrantyStatus: string | null;
    sourceQuotationId: string | null;
    linkedQuotationId: string | null;
  }>(
    `SELECT j.id::text, j.job_card_reference AS "jobCardReference", j.customer_name AS "customerName",
            j.customer_type AS "customerType", j.b2b_branch_school AS "b2bBranchSchool",
            j.customer_contact AS "customerContact", j.item_description AS "itemDescription",
            j.model_no AS "modelNo", j.job_final_status AS "jobFinalStatus",
            j.warranty_status AS "warrantyStatus", j.quotation_id::text AS "sourceQuotationId",
            (SELECT l.quotation_id::text FROM job_card_quotation_links l WHERE l.job_card_id = j.id) AS "linkedQuotationId"
       FROM service_job_cards j WHERE j.id = $1 ${forUpdate ? 'FOR UPDATE OF j' : ''}`,
    [jobCardId],
  );
  return result.rows[0] ?? null;
}

export async function insertQuotationJobLink(
  client: PoolClient,
  input: {
    jobCardId: string;
    quotationId: string;
    profileId: string;
    kind: 'new' | 'old';
    note: string | null;
  },
) {
  await client.query(
    `INSERT INTO job_card_quotation_links (job_card_id, quotation_id, created_by, link_kind, note)
     VALUES ($1, $2, $3, $4, $5)`,
    [input.jobCardId, input.quotationId, input.profileId, input.kind, input.note],
  );
}

export async function deleteQuotationJobLink(
  client: PoolClient,
  jobCardId: string,
  quotationId: string,
) {
  const result = await client.query(
    `DELETE FROM job_card_quotation_links WHERE job_card_id = $1 AND quotation_id = $2`,
    [jobCardId, quotationId],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function setNoJobOldRecord(client: PoolClient, quotationId: string, value: boolean) {
  await client.query(`UPDATE quotations SET no_job_old_record = $2 WHERE id = $1`, [
    quotationId,
    value,
  ]);
}

/** Job cards that look like the quotation: same customer name, phone or model. Newest first. */
export async function suggestJobsForQuotation(client: PoolClient, quotationId: string) {
  const result = await client.query<
    PickJob & { why: string; closed: boolean; alreadyLinked: boolean }
  >(
    `WITH q AS (SELECT customer_name, contact_number, products FROM quotations WHERE id = $1)
     SELECT j.id::text, j.job_card_reference AS "jobCardReference", j.customer_name AS "customerName",
            j.customer_type AS "customerType", j.b2b_branch_school AS "b2bBranchSchool",
            j.customer_contact AS "customerContact", j.item_description AS "itemDescription",
            j.model_no AS "modelNo", j.job_final_status AS "jobFinalStatus",
            j.warranty_status AS "warrantyStatus", j.complaint, j.technician_name AS "technicianName",
            j.brand, j.serial_no AS "serialNo", j.final_status AS "finalStatus",
            GREATEST((CURRENT_DATE - j.created_at::date), 0)::int AS "openDays",
            NULL::text AS "quotationReference",
            concat_ws(' · ',
              CASE WHEN lower(btrim(j.customer_name)) = lower(btrim(q.customer_name)) THEN 'same customer' END,
              CASE WHEN regexp_replace(coalesce(j.customer_contact, ''), '\\D', '', 'g') <> ''
                        AND right(regexp_replace(coalesce(j.customer_contact, ''), '\\D', '', 'g'), 8)
                          = right(regexp_replace(coalesce(q.contact_number, ''), '\\D', '', 'g'), 8)
                   THEN 'same phone' END,
              CASE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(q.products) u
                                 WHERE lower(coalesce(u->>'partNo', '')) <> ''
                                   AND lower(coalesce(u->>'partNo', '')) = lower(coalesce(j.model_no, '')))
                   THEN 'same model' END) AS why,
            (j.job_final_status IN ('Delivered', 'Cancelled', 'Rejected', 'BER') OR j.final_status IS NOT NULL) AS closed,
            (EXISTS (SELECT 1 FROM job_card_quotation_links l WHERE l.job_card_id = j.id)
              OR j.quotation_id IS NOT NULL) AS "alreadyLinked"
       FROM service_job_cards j, q
      WHERE lower(btrim(j.customer_name)) = lower(btrim(q.customer_name))
         OR (regexp_replace(coalesce(j.customer_contact, ''), '\\D', '', 'g') <> ''
             AND right(regexp_replace(coalesce(j.customer_contact, ''), '\\D', '', 'g'), 8)
               = right(regexp_replace(coalesce(q.contact_number, ''), '\\D', '', 'g'), 8))
      ORDER BY j.created_at DESC, j.id DESC
      LIMIT 20`,
    [quotationId],
  );
  return result.rows;
}

/** People who hold a permission: used to address bell items and mail. */
export async function profilesWithPermission(client: PoolClient, code: string) {
  const result = await client.query<{ id: string; email: string; displayName: string }>(
    `SELECT DISTINCT p.id::text, p.email, p.display_name AS "displayName"
       FROM profiles p
       JOIN profile_roles pr ON pr.profile_id = p.id
       JOIN role_permissions rp ON rp.role_id = pr.role_id
       JOIN permissions pm ON pm.id = rp.permission_id
      WHERE p.active AND pm.code = $1`,
    [code],
  );
  return result.rows;
}

/** Any job card at all (open or closed): used by the "Link existing job card" search. */
export async function searchAnyJobs(client: PoolClient, search: string): Promise<PickJob[]> {
  const term = `%${search.trim()}%`;
  const result = await client.query<PickJob>(
    `SELECT j.id::text, j.job_card_reference AS "jobCardReference", j.customer_name AS "customerName",
            j.customer_type AS "customerType", j.b2b_branch_school AS "b2bBranchSchool",
            j.customer_contact AS "customerContact", j.item_description AS "itemDescription",
            j.model_no AS "modelNo", j.job_final_status AS "jobFinalStatus",
            j.warranty_status AS "warrantyStatus", j.complaint, j.technician_name AS "technicianName",
            j.brand, j.serial_no AS "serialNo", j.final_status AS "finalStatus",
            GREATEST((CURRENT_DATE - j.created_at::date), 0)::int AS "openDays",
            (SELECT q.quotation_reference FROM quotations q
              WHERE q.id = j.quotation_id
                 OR q.id = (SELECT l.quotation_id FROM job_card_quotation_links l WHERE l.job_card_id = j.id)
              LIMIT 1) AS "quotationReference"
       FROM service_job_cards j
      WHERE j.job_card_reference ILIKE $1 OR j.customer_name ILIKE $1 OR j.customer_contact ILIKE $1
         OR j.model_no ILIKE $1 OR j.serial_no ILIKE $1
      ORDER BY j.created_at DESC, j.id DESC
      LIMIT 30`,
    [term],
  );
  return result.rows;
}

export async function recentWarrantyChanges(client: PoolClient, days: number) {
  const result = await client.query<{
    id: string;
    at: string;
    who: string | null;
    jobCardId: string | null;
    metadata: Record<string, unknown>;
  }>(
    `SELECT a.id::text, a.occurred_at::text AS at,
            (SELECT display_name FROM profiles p WHERE p.id = a.actor_profile_id) AS who,
            a.target_id AS "jobCardId", a.metadata
       FROM audit_events a
      WHERE a.action = 'job_card.warranty_changed_for_quotation'
        AND a.occurred_at > now() - ($1::int * interval '1 day')
      ORDER BY a.occurred_at DESC LIMIT 20`,
    [days],
  );
  return result.rows;
}
