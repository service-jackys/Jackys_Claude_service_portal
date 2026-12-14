import type { PoolClient } from 'pg';

// Model service types (migration 120). One row per model; the job card's automatic service charge
// follows the type and the warranty status. See apps/api/src/job-cards/service-type.ts for the rules.
export const SERVICE_TYPES = [
  'SDA',
  'MDA Standard',
  'MDA Built-in',
  'MDA Gas charging',
  'AC',
] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

export function isServiceType(value: unknown): value is ServiceType {
  return (SERVICE_TYPES as readonly string[]).includes(String(value));
}

/** The key a model is matched on: the code, trimmed, upper case, inner spaces collapsed. */
export function modelKeyOf(modelNo: string | null | undefined): string {
  return (modelNo ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
}

export type ModelServiceTypeRecord = {
  id: string;
  modelKey: string;
  modelNo: string;
  brand: string | null;
  mainGroup: string | null;
  groupName: string | null;
  subGroup: string | null;
  serviceType: ServiceType;
  status: 'verified' | 'unverified';
  enteredByName: string | null;
  verifiedByName: string | null;
  verifiedAt: Date | null;
  updatedAt: Date;
};

export type ServiceTypeRequestRecord = {
  id: string;
  modelKey: string;
  modelNo: string;
  kind: 'new' | 'change' | 'conflict';
  requestedType: ServiceType;
  masterType: ServiceType | null;
  masterStatus: 'verified' | 'unverified' | null;
  jobCardId: string | null;
  jobReference: string | null;
  reason: string | null;
  requestedByName: string | null;
  status: 'open' | 'verified' | 'changed' | 'rejected';
  resolvedByName: string | null;
  resolvedAt: Date | null;
  resolutionNote: string | null;
  createdAt: Date;
  brand: string | null;
  groupName: string | null;
  mainGroup: string | null;
};

const masterColumns = `
  m.id, m.model_key AS "modelKey", m.model_no AS "modelNo", m.brand,
  m.main_group AS "mainGroup", m.group_name AS "groupName", m.sub_group AS "subGroup",
  m.service_type AS "serviceType", m.status,
  eb.display_name AS "enteredByName", vb.display_name AS "verifiedByName",
  m.verified_at AS "verifiedAt", m.updated_at AS "updatedAt"
`;
const masterJoins = `
  LEFT JOIN profiles eb ON eb.id = m.entered_by
  LEFT JOIN profiles vb ON vb.id = m.verified_by
`;

export async function findModelServiceType(
  client: PoolClient,
  modelNo: string | null | undefined,
): Promise<ModelServiceTypeRecord | null> {
  const key = modelKeyOf(modelNo);
  if (!key) return null;
  const result = await client.query<ModelServiceTypeRecord>(
    `SELECT ${masterColumns} FROM model_service_types m ${masterJoins} WHERE m.model_key = $1`,
    [key],
  );
  return result.rows[0] ?? null;
}

export async function listModelServiceTypes(
  client: PoolClient,
  status?: 'verified' | 'unverified',
): Promise<ModelServiceTypeRecord[]> {
  const result = await client.query<ModelServiceTypeRecord>(
    `SELECT ${masterColumns} FROM model_service_types m ${masterJoins}
     WHERE ($1::text IS NULL OR m.status = $1)
     ORDER BY m.model_no`,
    [status ?? null],
  );
  return result.rows;
}

export async function insertModelServiceType(
  client: PoolClient,
  input: {
    modelNo: string;
    brand: string | null;
    mainGroup: string | null;
    groupName: string | null;
    subGroup: string | null;
    serviceType: ServiceType;
    status: 'verified' | 'unverified';
    enteredBy: string | null;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO model_service_types
       (model_key, model_no, brand, main_group, group_name, sub_group, service_type, status,
        entered_by, verified_by, verified_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::text, $9::bigint,
       CASE WHEN $8::text = 'verified' THEN $9::bigint END,
       CASE WHEN $8::text = 'verified' THEN now() END)
     ON CONFLICT (model_key) DO NOTHING`,
    [
      modelKeyOf(input.modelNo),
      input.modelNo.trim(),
      input.brand,
      input.mainGroup,
      input.groupName,
      input.subGroup,
      input.serviceType,
      input.status,
      input.enteredBy,
    ],
  );
}

export async function setModelServiceType(
  client: PoolClient,
  modelKey: string,
  serviceType: ServiceType,
  profileId: string,
): Promise<void> {
  await client.query(
    `UPDATE model_service_types
        SET service_type = $2, status = 'verified', verified_by = $3, verified_at = now(),
            updated_at = now()
      WHERE model_key = $1`,
    [modelKey, serviceType, profileId],
  );
}

const requestSelect = `
  SELECT r.id, r.model_key AS "modelKey", r.model_no AS "modelNo", r.kind,
         r.requested_type AS "requestedType", r.master_type AS "masterType",
         m.status AS "masterStatus", r.job_card_id AS "jobCardId",
         r.job_reference AS "jobReference", r.reason, rb.display_name AS "requestedByName",
         r.status, vb.display_name AS "resolvedByName", r.resolved_at AS "resolvedAt",
         r.resolution_note AS "resolutionNote", r.created_at AS "createdAt",
         m.brand, m.group_name AS "groupName", m.main_group AS "mainGroup"
    FROM model_service_type_requests r
    LEFT JOIN model_service_types m ON m.model_key = r.model_key
    LEFT JOIN profiles rb ON rb.id = r.requested_by
    LEFT JOIN profiles vb ON vb.id = r.resolved_by
`;

export async function listServiceTypeRequests(
  client: PoolClient,
  status: 'open' | 'resolved',
): Promise<ServiceTypeRequestRecord[]> {
  const result = await client.query<ServiceTypeRequestRecord>(
    `${requestSelect}
      WHERE ${status === 'open' ? "r.status = 'open'" : "r.status <> 'open'"}
      ORDER BY r.created_at DESC
      LIMIT 500`,
  );
  return result.rows;
}

export async function findServiceTypeRequest(
  client: PoolClient,
  id: string,
): Promise<ServiceTypeRequestRecord | null> {
  const result = await client.query<ServiceTypeRequestRecord>(`${requestSelect} WHERE r.id = $1`, [
    id,
  ]);
  return result.rows[0] ?? null;
}

export async function countOpenServiceTypeRequests(client: PoolClient): Promise<number> {
  const result = await client.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM model_service_type_requests WHERE status = 'open'`,
  );
  return result.rows[0]?.n ?? 0;
}

export async function hasOpenRequest(
  client: PoolClient,
  modelKey: string,
  requestedType: ServiceType,
  jobCardId: string | null,
): Promise<boolean> {
  const result = await client.query(
    `SELECT 1 FROM model_service_type_requests
      WHERE status = 'open' AND model_key = $1 AND requested_type = $2
        AND job_card_id IS NOT DISTINCT FROM $3::bigint`,
    [modelKey, requestedType, jobCardId],
  );
  return result.rows.length > 0;
}

export async function insertServiceTypeRequest(
  client: PoolClient,
  input: {
    modelNo: string;
    kind: 'new' | 'change' | 'conflict';
    requestedType: ServiceType;
    masterType: ServiceType | null;
    jobCardId: string | null;
    jobReference: string | null;
    reason: string | null;
    requestedBy: string | null;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO model_service_type_requests
       (model_key, model_no, kind, requested_type, master_type, job_card_id, job_reference, reason,
        requested_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      modelKeyOf(input.modelNo),
      input.modelNo.trim(),
      input.kind,
      input.requestedType,
      input.masterType,
      input.jobCardId,
      input.jobReference,
      input.reason,
      input.requestedBy,
    ],
  );
}

export async function resolveServiceTypeRequest(
  client: PoolClient,
  id: string,
  status: 'verified' | 'changed' | 'rejected',
  profileId: string,
  note: string | null,
): Promise<void> {
  await client.query(
    `UPDATE model_service_type_requests
        SET status = $2, resolved_by = $3, resolved_at = now(), resolution_note = $4
      WHERE id = $1`,
    [id, status, profileId, note],
  );
}

/** Closes the other open requests of a model that asked for the type just approved. */
export async function closeSiblingRequests(
  client: PoolClient,
  modelKey: string,
  approvedType: ServiceType,
  exceptId: string,
  profileId: string,
  note: string,
): Promise<number> {
  const result = await client.query(
    `UPDATE model_service_type_requests
        SET status = 'verified', resolved_by = $4, resolved_at = now(), resolution_note = $5
      WHERE status = 'open' AND model_key = $1 AND requested_type = $2 AND id <> $3::uuid`,
    [modelKey, approvedType, exceptId, profileId, note],
  );
  return result.rowCount ?? 0;
}

/** The service type a job card was saved with, and the job's reference. */
export async function setJobCardServiceType(
  client: PoolClient,
  jobCardId: string,
  serviceType: ServiceType | null,
): Promise<void> {
  await client.query(`UPDATE service_job_cards SET service_type = $2 WHERE id = $1`, [
    jobCardId,
    serviceType,
  ]);
}
