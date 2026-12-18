import type { PoolClient } from 'pg';

export type RoiTaskRecord = {
  id: string;
  ownerProfileId: string;
  ownerName: string;
  title: string;
  notes: string | null;
  kind: string;
  status: string;
  priority: string;
  startDate: string | null;
  dueDate: string | null;
  percentComplete: number;
  remarks: string | null;
  completedAt: Date | null;
  archivedAt: Date | null;
  sortOrder: number;
  recordType: string | null;
  recordId: string | null;
  recordLabel: string | null;
  createdByProfileId: string | null;
  assignedByProfileId: string | null;
  assignedByName: string | null;
  links: RoiTaskLinkSummary[];
  createdAt: Date;
  updatedAt: Date;
};

// The other end of a link, as shown on a task (modification #402).
export type RoiTaskLinkSummary = {
  taskId: string;
  title: string;
  ownerName: string;
  status: string;
  priority: string;
  dueDate: string | null;
  percentComplete: number;
  linkedById: string | null;
  linkedByName: string | null;
  linkedAt: string;
};

export type RoiTaskRecordLink = {
  type:
    | 'quotation'
    | 'inspection'
    | 'job_card'
    | 'amc_contract'
    | 'thomson_sale'
    | 'vas_sale'
    | 'di_job';
  id: string;
};

// The record a task points at: its reference and customer, and the permission needed to open it.
export type RoiLinkedRecord = { label: string; permission: string };

const recordSpecs = {
  quotation: {
    sql: `SELECT quotation_reference AS reference, customer_name AS customer
            FROM quotations WHERE id = $1`,
    permission: 'quotation.read',
  },
  inspection: {
    sql: `SELECT inspection_reference AS reference, customer_name AS customer
            FROM inspections WHERE id = $1`,
    permission: 'inspection.read',
  },
  job_card: {
    sql: `SELECT job_card_reference AS reference, customer_name AS customer
            FROM service_job_cards WHERE id = $1`,
    permission: 'service_job_card.read',
  },
  amc_contract: {
    sql: `SELECT amc_contract_reference AS reference, client_name AS customer
            FROM amc_contracts WHERE id = $1`,
    permission: 'amc_contract.read',
  },
  thomson_sale: {
    sql: `SELECT thomson_sale_reference AS reference, client_name AS customer
            FROM thomson_sales WHERE id = $1`,
    permission: 'thomson_sale.read',
  },
  vas_sale: {
    sql: `SELECT vas_sale_reference AS reference, customer_name AS customer
            FROM vas_sales WHERE id = $1`,
    permission: 'vas_sale.read',
  },
  di_job: {
    sql: `SELECT reference, customer_name AS customer FROM di_jobs WHERE id = $1`,
    permission: 'di_jobs.read',
  },
} as const;

export async function findRoiLinkedRecord(
  client: PoolClient,
  link: RoiTaskRecordLink,
): Promise<RoiLinkedRecord | null> {
  const spec = recordSpecs[link.type];
  if (!spec || !/^\d+$/.test(link.id)) return null;
  const result = await client.query<{ reference: string; customer: string | null }>(spec.sql, [
    link.id,
  ]);
  const row = result.rows[0];
  if (!row) return null;
  return {
    label: row.customer?.trim() ? `${row.reference} \u00B7 ${row.customer.trim()}` : row.reference,
    permission: spec.permission,
  };
}

export type RoiTaskWrite = {
  title?: string;
  notes?: string | null;
  kind?: string;
  status?: string;
  priority?: string;
  startDate?: string | null;
  dueDate?: string | null;
  percentComplete?: number;
  remarks?: string | null;
  sortOrder?: number;
  ownerProfileId?: string;
  // Day (YYYY-MM-DD) a completed task was finished; defaults to today.
  completedOn?: string | null;
  // Completed tasks only: true moves it to the archive, false restores it.
  archived?: boolean;
  // Optional link to one quotation, inspection, job card or issued calculator quote (set when the task is created).
  record?: (RoiTaskRecordLink & { label: string }) | null;
  // Who typed the task in (an administrator may create it for another user); defaults to the owner.
  createdByProfileId?: string | null;
};

// Dates travel as plain YYYY-MM-DD strings, never as JS Dates, so a Dubai
// calendar day cannot shift by a timezone conversion.
const columns = `
  t.id, t.owner_profile_id AS "ownerProfileId", p.display_name AS "ownerName",
  t.title, t.notes, t.kind, t.status, t.priority,
  to_char(t.start_date, 'YYYY-MM-DD') AS "startDate",
  to_char(t.due_date, 'YYYY-MM-DD') AS "dueDate",
  t.percent_complete AS "percentComplete", t.remarks,
  t.completed_at AS "completedAt", t.archived_at AS "archivedAt", t.sort_order AS "sortOrder",
  t.record_type AS "recordType", t.record_id::text AS "recordId", t.record_label AS "recordLabel",
  t.created_by_profile_id::text AS "createdByProfileId",
  t.assigned_by_profile_id::text AS "assignedByProfileId", ap.display_name AS "assignedByName",
  COALESCE((
    SELECT json_agg(json_build_object(
             'taskId', o.id::text, 'title', o.title, 'ownerName', op.display_name,
             'status', o.status, 'priority', o.priority,
             'dueDate', to_char(o.due_date, 'YYYY-MM-DD'),
             'percentComplete', o.percent_complete,
             'linkedById', l.linked_by::text, 'linkedByName', lp.display_name,
             'linkedAt', l.linked_at) ORDER BY l.linked_at, l.id)
      FROM roi_task_links l
      JOIN roi_tasks o ON o.id = CASE WHEN l.task_low = t.id THEN l.task_high ELSE l.task_low END
      JOIN profiles op ON op.id = o.owner_profile_id
      LEFT JOIN profiles lp ON lp.id = l.linked_by
     WHERE l.task_low = t.id OR l.task_high = t.id
  ), '[]'::json) AS links,
  t.created_at AS "createdAt", t.updated_at AS "updatedAt"
`;
const from = `FROM roi_tasks t JOIN profiles p ON p.id = t.owner_profile_id
  LEFT JOIN profiles ap ON ap.id = t.assigned_by_profile_id`;

export type RoiTaskFilters = {
  owner: string | null; // null = every user (administrators only)
  status?: string;
  kind?: string;
  priority?: string;
  search?: string;
  recordType?: string;
  recordId?: string;
};

export async function listRoiTasks(
  client: PoolClient,
  filters: RoiTaskFilters,
): Promise<RoiTaskRecord[]> {
  const values: unknown[] = [];
  const where: string[] = [];
  const add = (value: unknown) => {
    values.push(value);
    return `$${values.length}`;
  };
  if (filters.owner) where.push(`t.owner_profile_id = ${add(filters.owner)}`);
  if (filters.status) where.push(`t.status = ${add(filters.status)}`);
  if (filters.kind) where.push(`t.kind = ${add(filters.kind)}`);
  if (filters.priority) where.push(`t.priority = ${add(filters.priority)}`);
  if (filters.recordType && filters.recordId) {
    where.push(`t.record_type = ${add(filters.recordType)}`);
    where.push(`t.record_id = ${add(filters.recordId)}::bigint`);
  }
  if (filters.search) {
    const like = add(`%${filters.search.replace(/[\\%_]/g, '\\$&')}%`);
    where.push(`(t.title ILIKE ${like} OR t.remarks ILIKE ${like} OR t.notes ILIKE ${like})`);
  }
  const result = await client.query<RoiTaskRecord>(
    `SELECT ${columns} ${from}
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY t.sort_order, t.id`,
    values,
  );
  return result.rows;
}

export async function findRoiTask(
  client: PoolClient,
  id: string,
  forUpdate = false,
): Promise<RoiTaskRecord | null> {
  const result = await client.query<RoiTaskRecord>(
    `SELECT ${columns} ${from} WHERE t.id = $1 ${forUpdate ? 'FOR UPDATE OF t' : ''}`,
    [id],
  );
  return result.rows[0] ?? null;
}

// Completing a task stamps completed_at and fills it to 100%; reopening a
// finished task clears the stamp so it moves back to the open objectives.
export async function insertRoiTask(
  client: PoolClient,
  ownerProfileId: string,
  input: RoiTaskWrite,
): Promise<string> {
  const status = input.status ?? 'not_started';
  const percent = status === 'completed' ? 100 : (input.percentComplete ?? 0);
  const result = await client.query<{ id: string }>(
    `INSERT INTO roi_tasks (owner_profile_id, title, notes, kind, status, priority, start_date,
                            due_date, percent_complete, remarks, completed_at, sort_order,
                            record_type, record_id, record_label, created_by_profile_id)
     VALUES ($1, $2, $3, COALESCE($4, 'task'), $5, COALESCE($6, 'medium'), $7::date, $8::date, $9,
             $10, CASE WHEN $5 = 'completed' THEN COALESCE($12::date + time '12:00', now()) END,
             COALESCE($11, (SELECT COALESCE(max(sort_order), 0) + 10 FROM roi_tasks
                            WHERE owner_profile_id = $1)),
             $13, $14::bigint, $15, COALESCE($16::bigint, $1::bigint))
     RETURNING id`,
    [
      ownerProfileId,
      input.title,
      input.notes ?? null,
      input.kind ?? null,
      status,
      input.priority ?? null,
      input.startDate ?? null,
      input.dueDate ?? null,
      percent,
      input.remarks ?? null,
      input.sortOrder ?? null,
      input.completedOn ?? null,
      input.record?.type ?? null,
      input.record?.id ?? null,
      input.record?.label ?? null,
      input.createdByProfileId ?? null,
    ],
  );
  return result.rows[0].id;
}

export async function updateRoiTask(
  client: PoolClient,
  id: string,
  patch: RoiTaskWrite,
  current: RoiTaskRecord,
): Promise<void> {
  const next = { ...patch };
  // Moving the % drives the status: 100 completes, lowering a finished task
  // reopens it, and the first progress on an unstarted task starts it.
  if (next.status === undefined && next.percentComplete !== undefined) {
    if (next.percentComplete >= 100) next.status = 'completed';
    else if (current.status === 'completed') next.status = 'in_progress';
    else if (current.status === 'not_started' && next.percentComplete > 0)
      next.status = 'in_progress';
  }
  const finalStatus = next.status ?? current.status;
  if (finalStatus === 'completed') next.percentComplete = 100;
  const map: Array<[keyof RoiTaskWrite, string, string?]> = [
    ['title', 'title'],
    ['notes', 'notes'],
    ['kind', 'kind'],
    ['status', 'status'],
    ['priority', 'priority'],
    ['startDate', 'start_date', '::date'],
    ['dueDate', 'due_date', '::date'],
    ['percentComplete', 'percent_complete'],
    ['remarks', 'remarks'],
    ['sortOrder', 'sort_order'],
    ['ownerProfileId', 'owner_profile_id'],
  ];
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [key, column, cast] of map) {
    if (next[key] === undefined) continue;
    values.push(next[key]);
    sets.push(`${column} = $${values.length}${cast ?? ''}`);
  }
  if (finalStatus === 'completed' && next.completedOn) {
    values.push(next.completedOn);
    sets.push(`completed_at = $${values.length}::date + time '12:00'`);
  } else if (finalStatus === 'completed' && current.status !== 'completed')
    sets.push('completed_at = now()');
  if (finalStatus !== 'completed' && current.status === 'completed')
    sets.push('completed_at = NULL');
  // Finishing a task also closes its end date on the day it was finished (never before
  // the start date), unless the request sets an end date itself.
  if (finalStatus === 'completed' && current.status !== 'completed' && next.dueDate === undefined) {
    values.push(next.completedOn ?? null);
    const day = `COALESCE($${values.length}::date, (now() AT TIME ZONE 'Asia/Dubai')::date)`;
    sets.push(`due_date = GREATEST(COALESCE(start_date, ${day}), ${day})`);
  }
  // Reopening a task always brings it back out of the archive.
  if (finalStatus !== 'completed') sets.push('archived_at = NULL');
  else if (next.archived === true) sets.push('archived_at = COALESCE(archived_at, now())');
  else if (next.archived === false) sets.push('archived_at = NULL');
  if (!sets.length) return;
  values.push(id);
  await client.query(
    `UPDATE roi_tasks SET ${sets.join(', ')}, updated_at = now() WHERE id = $${values.length}`,
    values,
  );
}

export async function deleteRoiTask(client: PoolClient, id: string): Promise<boolean> {
  const result = await client.query('DELETE FROM roi_tasks WHERE id = $1', [id]);
  return (result.rowCount ?? 0) > 0;
}

export async function importRoiTasks(
  client: PoolClient,
  ownerProfileId: string,
  tasks: Array<{
    title: string;
    kind?: string;
    status?: string;
    priority?: string;
    percentComplete?: number;
    remarks?: string | null;
    startDate?: string | null;
    dueDate?: string | null;
    completedOn?: string | null;
  }>,
): Promise<number> {
  let added = 0;
  for (const task of tasks) {
    // Skip a title this owner already has, so the import can be re-run safely.
    const dup = await client.query(
      `SELECT 1 FROM roi_tasks WHERE owner_profile_id = $1 AND lower(title) = lower($2) LIMIT 1`,
      [ownerProfileId, task.title],
    );
    if (dup.rowCount) continue;
    const id = await insertRoiTask(client, ownerProfileId, task);
    if (task.completedOn && (task.status ?? 'not_started') === 'completed') {
      await client.query(
        `UPDATE roi_tasks SET completed_at = $2::date + time '12:00' WHERE id = $1`,
        [id, task.completedOn],
      );
    }
    added += 1;
  }
  return added;
}

export type RoiSettings = { toEmails: string[]; ccEmails: string[]; signature: string };

export async function readRoiSettings(
  client: PoolClient,
  profileId: string,
): Promise<RoiSettings | null> {
  const result = await client.query<RoiSettings>(
    `SELECT to_emails AS "toEmails", cc_emails AS "ccEmails", signature
     FROM roi_settings WHERE owner_profile_id = $1`,
    [profileId],
  );
  return result.rows[0] ?? null;
}

export async function saveRoiSettings(
  client: PoolClient,
  profileId: string,
  settings: RoiSettings,
): Promise<void> {
  await client.query(
    `INSERT INTO roi_settings (owner_profile_id, to_emails, cc_emails, signature)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (owner_profile_id) DO UPDATE
       SET to_emails = EXCLUDED.to_emails, cc_emails = EXCLUDED.cc_emails,
           signature = EXCLUDED.signature, updated_at = now()`,
    [profileId, settings.toEmails, settings.ccEmails, settings.signature],
  );
}

export type RoiReportRecord = {
  id: string;
  weekYear: number;
  weekNumber: number;
  weekEnding: string;
  subject: string;
  toEmails: string[];
  ccEmails: string[];
  includesSummary: boolean;
  counts: Record<string, number>;
  source: string;
  createdAt: Date;
};

export async function insertRoiReport(
  client: PoolClient,
  ownerProfileId: string,
  input: {
    weekYear: number;
    weekNumber: number;
    weekEnding: string;
    subject: string;
    toEmails: string[];
    ccEmails: string[];
    includesSummary: boolean;
    counts: Record<string, number>;
    source: string;
  },
): Promise<string> {
  const result = await client.query<{ id: string }>(
    `INSERT INTO roi_reports (owner_profile_id, week_year, week_number, week_ending, subject,
                              to_emails, cc_emails, includes_summary, counts, source)
     VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8, $9::jsonb, $10)
     RETURNING id`,
    [
      ownerProfileId,
      input.weekYear,
      input.weekNumber,
      input.weekEnding,
      input.subject,
      input.toEmails,
      input.ccEmails,
      input.includesSummary,
      JSON.stringify(input.counts),
      input.source,
    ],
  );
  return result.rows[0].id;
}

export async function listRoiReports(
  client: PoolClient,
  ownerProfileId: string,
  limit = 20,
): Promise<RoiReportRecord[]> {
  const result = await client.query<RoiReportRecord>(
    `SELECT id, week_year AS "weekYear", week_number AS "weekNumber",
            to_char(week_ending, 'YYYY-MM-DD') AS "weekEnding", subject,
            to_emails AS "toEmails", cc_emails AS "ccEmails",
            includes_summary AS "includesSummary", counts, source, created_at AS "createdAt"
     FROM roi_reports WHERE owner_profile_id = $1
     ORDER BY created_at DESC LIMIT $2`,
    [ownerProfileId, limit],
  );
  return result.rows;
}

// Owners an administrator can pick from the Tasks tab.
export async function listRoiOwners(
  client: PoolClient,
): Promise<Array<{ id: string; name: string; email: string; tasks: number }>> {
  const result = await client.query(
    `SELECT p.id, p.display_name AS name, p.email,
            (SELECT count(*)::int FROM roi_tasks t WHERE t.owner_profile_id = p.id) AS tasks
     FROM profiles p WHERE p.active ORDER BY p.display_name`,
  );
  return result.rows;
}

// Archives the caller's completed tasks in one go. A null owner (administrator)
// may archive any user's; otherwise only the given owner's tasks are touched.
export async function archiveRoiTasks(
  client: PoolClient,
  ids: string[],
  owner: string | null,
): Promise<number> {
  const result = await client.query(
    `UPDATE roi_tasks SET archived_at = now(), updated_at = now()
     WHERE id = ANY($1::bigint[]) AND status = 'completed' AND archived_at IS NULL
       AND ($2::bigint IS NULL OR owner_profile_id = $2::bigint)`,
    [ids, owner],
  );
  return result.rowCount ?? 0;
}

// ---- links between tasks (modification #402) -------------------------------------------------
// A link only relates two tasks. Nothing here touches either task's owner, status, dates or progress.

const pairOf = (a: string, b: string): [string, string] =>
  BigInt(a) < BigInt(b) ? [a, b] : [b, a];

export async function findRoiTaskLink(
  client: PoolClient,
  a: string,
  b: string,
): Promise<{ id: string; linkedBy: string | null } | null> {
  const [low, high] = pairOf(a, b);
  const result = await client.query<{ id: string; linkedBy: string | null }>(
    `SELECT id::text AS id, linked_by::text AS "linkedBy" FROM roi_task_links
      WHERE task_low = $1 AND task_high = $2`,
    [low, high],
  );
  return result.rows[0] ?? null;
}

export async function insertRoiTaskLink(
  client: PoolClient,
  a: string,
  b: string,
  linkedBy: string,
): Promise<boolean> {
  const [low, high] = pairOf(a, b);
  const result = await client.query(
    `INSERT INTO roi_task_links (task_low, task_high, linked_by) VALUES ($1, $2, $3)
     ON CONFLICT (task_low, task_high) DO NOTHING`,
    [low, high, linkedBy],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function deleteRoiTaskLink(
  client: PoolClient,
  a: string,
  b: string,
): Promise<boolean> {
  const [low, high] = pairOf(a, b);
  const result = await client.query(
    `DELETE FROM roi_task_links WHERE task_low = $1 AND task_high = $2`,
    [low, high],
  );
  return (result.rowCount ?? 0) > 0;
}

// Hands a task to another user because of a link; the new owner sees who assigned it.
export async function assignRoiTask(
  client: PoolClient,
  id: string,
  ownerProfileId: string,
  assignedBy: string,
): Promise<void> {
  await client.query(
    `UPDATE roi_tasks SET owner_profile_id = $2, assigned_by_profile_id = $3, updated_at = now()
      WHERE id = $1 AND owner_profile_id <> $2`,
    [id, ownerProfileId, assignedBy],
  );
}

// Open (not archived) tasks that may be linked with the given task. A null owner (administrator)
// sees everyone's; otherwise only tasks the caller created and owns.
export async function listLinkableRoiTasks(
  client: PoolClient,
  taskId: string,
  caller: string | null,
): Promise<RoiTaskRecord[]> {
  const result = await client.query<RoiTaskRecord>(
    `SELECT ${columns} ${from}
      WHERE t.id <> $1 AND t.archived_at IS NULL
        AND ($2::bigint IS NULL
             OR (t.owner_profile_id = $2 AND t.created_by_profile_id = $2))
        AND NOT EXISTS (SELECT 1 FROM roi_task_links l
                         WHERE (l.task_low = $1 AND l.task_high = t.id)
                            OR (l.task_high = $1 AND l.task_low = t.id))
      ORDER BY t.owner_profile_id, t.sort_order, t.id`,
    [taskId, caller],
  );
  return result.rows;
}
