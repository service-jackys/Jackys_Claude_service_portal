import type { PoolClient } from 'pg';

export const TEAM_ROLES = [
  'supervisor',
  'technician',
  'helper',
  'carpenter_helper',
  'customer_care',
  'management',
] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];

export type ServiceStaffRecord = {
  id: string;
  name: string;
  teamRole: TeamRole;
  profileId: string | null;
  profileEmail: string | null;
  technicianId: string | null;
  technicianName: string | null;
  joinedOn: string | null;
  annualLeaveDays: number;
  managementOnly: boolean;
  active: boolean;
};

export type StaffLeaveRecord = {
  id: string;
  staffId: string;
  startsOn: string;
  endsOn: string;
  status: 'planned' | 'approved' | 'cancelled';
  note: string | null;
  overLimit: boolean;
  overrideReason: string | null;
  enteredByName: string | null;
  approvedByName: string | null;
  approvedAt: Date | null;
};

const staffColumns = `
  s.id, s.name, s.team_role AS "teamRole", s.profile_id AS "profileId", p.email AS "profileEmail",
  s.technician_id AS "technicianId", t.name AS "technicianName",
  to_char(s.joined_on, 'YYYY-MM-DD') AS "joinedOn",
  s.annual_leave_days AS "annualLeaveDays", s.management_only AS "managementOnly", s.active
`;
const staffFrom = `
  FROM service_staff s
  LEFT JOIN profiles p ON p.id = s.profile_id
  LEFT JOIN technicians t ON t.id = s.technician_id
`;
const leaveColumns = `
  l.id, l.staff_id AS "staffId", to_char(l.starts_on, 'YYYY-MM-DD') AS "startsOn",
  to_char(l.ends_on, 'YYYY-MM-DD') AS "endsOn", l.status, l.note, l.over_limit AS "overLimit",
  l.override_reason AS "overrideReason", eb.display_name AS "enteredByName",
  ab.display_name AS "approvedByName", l.approved_at AS "approvedAt"
`;
const leaveFrom = `
  FROM staff_leaves l
  LEFT JOIN profiles eb ON eb.id = l.entered_by_profile_id
  LEFT JOIN profiles ab ON ab.id = l.approved_by_profile_id
`;

export async function listServiceStaff(client: PoolClient): Promise<ServiceStaffRecord[]> {
  const result = await client.query<ServiceStaffRecord>(
    `SELECT ${staffColumns} ${staffFrom} ORDER BY s.active DESC, s.name`,
  );
  return result.rows;
}

export async function findServiceStaff(
  client: PoolClient,
  id: string,
): Promise<ServiceStaffRecord | null> {
  const result = await client.query<ServiceStaffRecord>(
    `SELECT ${staffColumns} ${staffFrom} WHERE s.id = $1`,
    [id],
  );
  return result.rows[0] ?? null;
}

export async function findServiceStaffByProfile(
  client: PoolClient,
  profileId: string,
): Promise<ServiceStaffRecord | null> {
  const result = await client.query<ServiceStaffRecord>(
    `SELECT ${staffColumns} ${staffFrom} WHERE s.profile_id = $1`,
    [profileId],
  );
  return result.rows[0] ?? null;
}

export type ServiceStaffInput = {
  name: string;
  teamRole: TeamRole;
  profileId: string | null;
  technicianId: string | null;
  joinedOn: string | null;
  annualLeaveDays: number;
  managementOnly: boolean;
  active: boolean;
};

export async function insertServiceStaff(
  client: PoolClient,
  input: ServiceStaffInput,
): Promise<string> {
  const result = await client.query<{ id: string }>(
    `INSERT INTO service_staff
       (name, team_role, profile_id, technician_id, joined_on, annual_leave_days, management_only, active)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [
      input.name,
      input.teamRole,
      input.profileId,
      input.technicianId,
      input.joinedOn,
      input.annualLeaveDays,
      input.managementOnly,
      input.active,
    ],
  );
  return result.rows[0].id;
}

export async function updateServiceStaff(
  client: PoolClient,
  id: string,
  input: ServiceStaffInput,
): Promise<void> {
  await client.query(
    `UPDATE service_staff SET name = $2, team_role = $3, profile_id = $4, technician_id = $5,
       joined_on = $6, annual_leave_days = $7, management_only = $8, active = $9, updated_at = now()
     WHERE id = $1`,
    [
      id,
      input.name,
      input.teamRole,
      input.profileId,
      input.technicianId,
      input.joinedOn,
      input.annualLeaveDays,
      input.managementOnly,
      input.active,
    ],
  );
}

export async function listLoginOptions(
  client: PoolClient,
): Promise<Array<{ id: string; name: string; email: string }>> {
  const result = await client.query(
    `SELECT id, display_name AS name, email FROM profiles WHERE active ORDER BY display_name`,
  );
  return result.rows;
}

export async function listTechnicianOptions(
  client: PoolClient,
): Promise<Array<{ id: string; name: string }>> {
  const result = await client.query(`SELECT id, name FROM technicians WHERE active ORDER BY name`);
  return result.rows;
}

export async function readRoleLimits(client: PoolClient): Promise<Record<string, number>> {
  const result = await client.query<{ team_role: string; max_off: number }>(
    `SELECT team_role, max_off FROM leave_role_limits`,
  );
  return Object.fromEntries(result.rows.map((row) => [row.team_role, row.max_off]));
}

export async function saveRoleLimits(
  client: PoolClient,
  limits: Record<string, number>,
): Promise<void> {
  for (const [role, max] of Object.entries(limits)) {
    await client.query(
      `INSERT INTO leave_role_limits (team_role, max_off) VALUES ($1, $2)
       ON CONFLICT (team_role) DO UPDATE SET max_off = EXCLUDED.max_off, updated_at = now()`,
      [role, max],
    );
  }
}

// Leave that touches a calendar year (cancelled leave is left out unless asked for).
export async function listLeaves(
  client: PoolClient,
  filter: { from: string; to: string; staffIds?: string[]; includeCancelled?: boolean },
): Promise<StaffLeaveRecord[]> {
  const result = await client.query<StaffLeaveRecord>(
    `SELECT ${leaveColumns} ${leaveFrom}
     WHERE l.ends_on >= $1::date AND l.starts_on <= $2::date
       AND ($3::bigint[] IS NULL OR l.staff_id = ANY($3::bigint[]))
       AND ($4::boolean OR l.status <> 'cancelled')
     ORDER BY l.starts_on, l.id`,
    [filter.from, filter.to, filter.staffIds ?? null, filter.includeCancelled ?? false],
  );
  return result.rows;
}

export async function findLeave(client: PoolClient, id: string): Promise<StaffLeaveRecord | null> {
  const result = await client.query<StaffLeaveRecord>(
    `SELECT ${leaveColumns} ${leaveFrom} WHERE l.id = $1`,
    [id],
  );
  return result.rows[0] ?? null;
}

export async function insertLeave(
  client: PoolClient,
  input: {
    staffId: string;
    startsOn: string;
    endsOn: string;
    status: 'planned' | 'approved';
    note: string | null;
    overLimit: boolean;
    overrideReason: string | null;
    profileId: string;
  },
): Promise<string> {
  const approved = input.status === 'approved';
  const result = await client.query<{ id: string }>(
    `INSERT INTO staff_leaves
       (staff_id, starts_on, ends_on, status, note, over_limit, override_reason,
        entered_by_profile_id, approved_by_profile_id, approved_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CASE WHEN $10 THEN now() END)
     RETURNING id`,
    [
      input.staffId,
      input.startsOn,
      input.endsOn,
      input.status,
      input.note,
      input.overLimit,
      input.overrideReason,
      input.profileId,
      approved ? input.profileId : null,
      approved,
    ],
  );
  return result.rows[0].id;
}

export async function updateLeave(
  client: PoolClient,
  id: string,
  input: {
    startsOn: string;
    endsOn: string;
    status: 'planned' | 'approved' | 'cancelled';
    note: string | null;
    overLimit: boolean;
    overrideReason: string | null;
    approverProfileId: string | null;
  },
): Promise<void> {
  await client.query(
    `UPDATE staff_leaves SET starts_on = $2, ends_on = $3, status = $4, note = $5,
       over_limit = $6, override_reason = $7,
       approved_by_profile_id = CASE WHEN $4 = 'approved' THEN COALESCE($8::bigint, approved_by_profile_id)
                                     WHEN $4 = 'planned' THEN NULL ELSE approved_by_profile_id END,
       approved_at = CASE WHEN $4 = 'approved' AND $8::bigint IS NOT NULL THEN now()
                          WHEN $4 = 'planned' THEN NULL ELSE approved_at END,
       updated_at = now()
     WHERE id = $1`,
    [
      id,
      input.startsOn,
      input.endsOn,
      input.status,
      input.note,
      input.overLimit,
      input.overrideReason,
      input.approverProfileId,
    ],
  );
}

// Other people of the same team role who are off in a date range.
export async function listRoleLeavesOverlapping(
  client: PoolClient,
  filter: { teamRole: string; from: string; to: string; excludeStaffId: string },
): Promise<
  Array<{ staffId: string; name: string; startsOn: string; endsOn: string; status: string }>
> {
  const result = await client.query(
    `SELECT l.staff_id AS "staffId", s.name, to_char(l.starts_on, 'YYYY-MM-DD') AS "startsOn",
            to_char(l.ends_on, 'YYYY-MM-DD') AS "endsOn", l.status
     FROM staff_leaves l JOIN service_staff s ON s.id = l.staff_id
     WHERE s.team_role = $1 AND s.active AND l.staff_id <> $4 AND l.status <> 'cancelled'
       AND l.ends_on >= $2::date AND l.starts_on <= $3::date
     ORDER BY l.starts_on`,
    [filter.teamRole, filter.from, filter.to, filter.excludeStaffId],
  );
  return result.rows;
}
