import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import type { Pool, PoolClient } from 'pg';
import {
  leaveCheckQuerySchema,
  leaveCreateSchema,
  leaveLimitsSchema,
  leavePatchSchema,
  leaveStaffSchema,
} from '../../../../packages/contracts/src/index.js';
import { insertAuditEvent } from '../../../../packages/db/src/audit.js';
import {
  findLeave,
  findServiceStaff,
  findServiceStaffByProfile,
  insertLeave,
  insertServiceStaff,
  listLeaves,
  listLoginOptions,
  listRoleLeavesOverlapping,
  listServiceStaff,
  listTechnicianOptions,
  readRoleLimits,
  saveRoleLimits,
  updateLeave,
  updateServiceStaff,
  type ServiceStaffInput,
  type ServiceStaffRecord,
  type StaffLeaveRecord,
} from '../../../../packages/db/src/staff-leave.js';
import { withTransaction } from '../../../../packages/db/src/transaction.js';
import type { ApplicationAuth } from '../auth/application-auth.js';
import { dayFirst } from '../day-first.js';

export class LeaveServiceError extends Error {
  constructor(
    public readonly code: 'not-found' | 'forbidden' | 'invalid' | 'over-limit',
    message: string,
  ) {
    super(message);
  }
}

const ROLE_ORDER = [
  'supervisor',
  'technician',
  'helper',
  'carpenter_helper',
  'customer_care',
  'management',
];
export const ROLE_LABELS: Record<string, string> = {
  supervisor: 'Technical Supervisor',
  technician: 'Technician',
  helper: 'Helper',
  carpenter_helper: 'Carpenter-cum-Helper',
  customer_care: 'Customer Care',
  management: 'Management',
};
const has = (auth: ApplicationAuth, code: string) =>
  auth.permissions.includes('*') || auth.permissions.includes(code);
const isAdmin = (auth: ApplicationAuth) => auth.permissions.includes('*');
const DAY = 86_400_000;
const toMs = (day: string) => Date.parse(day + 'T00:00:00Z');
const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const dubaiToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });

// Calendar days, both ends included.
export const leaveDays = (from: string, to: string) =>
  Math.round((toMs(to) - toMs(from)) / DAY) + 1;
// Days of a range that fall inside one calendar year.
export function daysInYear(from: string, to: string, year: number): number {
  const a = Math.max(toMs(from), toMs(`${year}-01-01`));
  const b = Math.min(toMs(to), toMs(`${year}-12-31`));
  return b < a ? 0 : Math.round((b - a) / DAY) + 1;
}

export function createLeaveService(pool: Pool) {
  // Who is visible to this person: Administrators and managers see everyone; others do not see
  // management-only staff (Administrator and Service Head); self-only users see just themselves.
  function visible(auth: ApplicationAuth, staff: ServiceStaffRecord[]): ServiceStaffRecord[] {
    const mine = (s: ServiceStaffRecord) => s.profileId !== null && s.profileId === auth.profileId;
    if (isAdmin(auth) || has(auth, 'leave_planner.manage')) return staff;
    if (has(auth, 'leave_planner.read')) return staff.filter((s) => !s.managementOnly || mine(s));
    return staff.filter(mine);
  }
  // Adding or changing leave: with the write permission for anyone visible, with only the
  // own-leave permission for the person's own row.
  function actableStaffOrThrow(auth: ApplicationAuth, staff: ServiceStaffRecord) {
    if (has(auth, 'leave_planner.write')) return;
    const own = staff.profileId !== null && staff.profileId === auth.profileId;
    if (!(has(auth, 'leave_planner.self') && own))
      throw new LeaveServiceError('forbidden', 'You can add or change only your own leave.');
  }
  async function visibleStaffOrThrow(client: PoolClient, auth: ApplicationAuth, staffId: string) {
    const staff = await findServiceStaff(client, staffId);
    if (!staff || !visible(auth, [staff]).length)
      throw new LeaveServiceError('not-found', 'That staff member was not found.');
    return staff;
  }

  // Clash and balance check for one range of leave.
  async function runCheck(
    client: PoolClient,
    staff: ServiceStaffRecord,
    startsOn: string,
    endsOn: string,
    excludeLeaveId?: string,
  ) {
    if (endsOn < startsOn)
      throw new LeaveServiceError('invalid', 'The last day cannot be before the first day.');
    if (leaveDays(startsOn, endsOn) > 366)
      throw new LeaveServiceError('invalid', 'Leave cannot be longer than a year.');
    const days = leaveDays(startsOn, endsOn);
    // 1) The same person cannot be booked twice for the same days.
    const own = (
      await listLeaves(client, { from: startsOn, to: endsOn, staffIds: [staff.id] })
    ).filter((l) => l.id !== excludeLeaveId);
    if (own.length)
      throw new LeaveServiceError(
        'invalid',
        `${staff.name} already has leave from ${own[0].startsOn} to ${own[0].endsOn}.`,
      );
    // 2) Days left in each calendar year the range touches.
    const y1 = Number(startsOn.slice(0, 4));
    const y2 = Number(endsOn.slice(0, 4));
    let leftAfter = 0;
    let exceeds = false;
    for (let year = y1; year <= y2; year += 1) {
      const existing = (
        await listLeaves(client, {
          from: `${year}-01-01`,
          to: `${year}-12-31`,
          staffIds: [staff.id],
        })
      ).filter((l) => l.id !== excludeLeaveId);
      const used = existing.reduce((sum, l) => sum + daysInYear(l.startsOn, l.endsOn, year), 0);
      const left = staff.annualLeaveDays - used - daysInYear(startsOn, endsOn, year);
      if (year === y1) leftAfter = left;
      if (left < 0) exceeds = true;
    }
    // 3) Role limit: on any day, people of the same team role off at once must stay within it.
    const clashes: Array<{
      staffId: string;
      name: string;
      startsOn: string;
      endsOn: string;
      status: string;
      overlapFrom: string;
      overlapTo: string;
    }> = [];
    let limit = 0;
    if (staff.teamRole !== 'management') {
      limit = (await readRoleLimits(client))[staff.teamRole] ?? 1;
      const others = await listRoleLeavesOverlapping(client, {
        teamRole: staff.teamRole,
        from: startsOn,
        to: endsOn,
        excludeStaffId: staff.id,
      });
      const clashDays = new Set<string>();
      for (let ms = toMs(startsOn); ms <= toMs(endsOn); ms += DAY) {
        const day = fromMs(ms);
        const off = new Set(
          others.filter((o) => o.startsOn <= day && o.endsOn >= day).map((o) => o.staffId),
        );
        if (off.size >= limit) clashDays.add(day);
      }
      for (const o of others) {
        const hit = [...clashDays].filter((d) => d >= o.startsOn && d <= o.endsOn).sort();
        if (hit.length) clashes.push({ ...o, overlapFrom: hit[0], overlapTo: hit[hit.length - 1] });
      }
    }
    return {
      days,
      entitled: staff.annualLeaveDays,
      leftAfter,
      exceeds,
      limit,
      teamRole: staff.teamRole,
      roleLabel: ROLE_LABELS[staff.teamRole],
      clashes,
      overLimit: clashes.length > 0,
      needsApproval: clashes.length > 0 || exceeds,
    };
  }

  async function planner(auth: ApplicationAuth, year: number) {
    if (!Number.isInteger(year) || year < 2000 || year > 2100)
      throw new LeaveServiceError('invalid', 'Choose a valid year.');
    const client = await pool.connect();
    try {
      const allStaff = (await listServiceStaff(client)).filter((s) => s.active);
      const staff = visible(auth, allStaff).sort(
        (a, b) =>
          ROLE_ORDER.indexOf(a.teamRole) - ROLE_ORDER.indexOf(b.teamRole) ||
          a.name.localeCompare(b.name),
      );
      const leaves = await listLeaves(client, {
        from: `${year}-01-01`,
        to: `${year}-12-31`,
        staffIds: staff.map((s) => s.id),
      });
      const today = dubaiToday();
      const rows = staff.map((s) => {
        const mine = leaves.filter((l) => l.staffId === s.id);
        const planned = mine.reduce((sum, l) => sum + daysInYear(l.startsOn, l.endsOn, year), 0);
        return {
          id: s.id,
          name: s.name,
          teamRole: s.teamRole,
          roleLabel: ROLE_LABELS[s.teamRole],
          managementOnly: s.managementOnly,
          entitled: s.annualLeaveDays,
          planned,
          left: s.annualLeaveDays - planned,
          leaves: mine.map((l) => ({
            ...l,
            days: leaveDays(l.startsOn, l.endsOn),
            taken: l.status === 'approved' && l.endsOn < today,
          })),
        };
      });
      return {
        year,
        staff: rows,
        limits: await readRoleLimits(client),
        canWrite: has(auth, 'leave_planner.write'),
        ownStaffId: has(auth, 'leave_planner.self')
          ? (allStaff.find((item) => item.profileId !== null && item.profileId === auth.profileId)
              ?.id ?? null)
          : null,
        canApprove: has(auth, 'leave_planner.approve'),
      };
    } finally {
      client.release();
    }
  }

  async function check(auth: ApplicationAuth, query: unknown) {
    const data = leaveCheckQuerySchema.parse(query);
    const client = await pool.connect();
    try {
      const staff = await visibleStaffOrThrow(client, auth, data.staffId);
      actableStaffOrThrow(auth, staff);
      return await runCheck(client, staff, data.startsOn, data.endsOn, data.excludeLeaveId);
    } finally {
      client.release();
    }
  }

  async function create(auth: ApplicationAuth, input: unknown, requestId: string = randomUUID()) {
    const data = leaveCreateSchema.parse(input);
    return withTransaction(pool, async (client) => {
      const staff = await visibleStaffOrThrow(client, auth, data.staffId);
      actableStaffOrThrow(auth, staff);
      const result = await runCheck(client, staff, data.startsOn, data.endsOn);
      const approver = has(auth, 'leave_planner.approve');
      let status: 'planned' | 'approved' = data.approve && approver ? 'approved' : 'planned';
      let overrideReason: string | null = null;
      if (result.needsApproval) {
        if (!approver)
          throw new LeaveServiceError(
            'over-limit',
            result.exceeds && !result.overLimit
              ? 'That is more than the leave days left. Only an approver can allow it, with a reason.'
              : 'Another person of the same team role is off then. Pick other dates, or ask an approver.',
          );
        if (!data.overrideReason || data.overrideReason.length < 3)
          throw new LeaveServiceError(
            'over-limit',
            'A reason is needed to approve past the limit.',
          );
        status = 'approved';
        overrideReason = data.overrideReason;
      }
      const id = await insertLeave(client, {
        staffId: staff.id,
        startsOn: data.startsOn,
        endsOn: data.endsOn,
        status,
        note: data.note || null,
        overLimit: result.needsApproval,
        overrideReason,
        profileId: auth.profileId,
      });
      await insertAuditEvent(client, {
        actorProfileId: auth.profileId,
        action: 'leave.created',
        targetType: 'staff_leave',
        targetId: id,
        metadata: {
          staff: staff.name,
          startsOn: data.startsOn,
          endsOn: data.endsOn,
          status,
          overLimit: result.needsApproval,
          overrideReason,
        },
        requestId,
      });
      return (await findLeave(client, id))!;
    });
  }

  async function update(
    auth: ApplicationAuth,
    id: string,
    input: unknown,
    requestId: string = randomUUID(),
  ) {
    const data = leavePatchSchema.parse(input);
    return withTransaction(pool, async (client) => {
      const current = await findLeave(client, id);
      if (!current) throw new LeaveServiceError('not-found', 'Leave not found.');
      const staff = await visibleStaffOrThrow(client, auth, current.staffId);
      actableStaffOrThrow(auth, staff);
      const approver = has(auth, 'leave_planner.approve');
      if (current.status === 'cancelled')
        throw new LeaveServiceError('invalid', 'That leave is cancelled.');
      const startsOn = data.startsOn ?? current.startsOn;
      const endsOn = data.endsOn ?? current.endsOn;
      let status = data.status ?? current.status;
      const datesChanged = startsOn !== current.startsOn || endsOn !== current.endsOn;
      // Approved leave is changed or cancelled only by an approver, and with a reason.
      if (current.status === 'approved' && (datesChanged || status !== 'approved')) {
        if (!approver)
          throw new LeaveServiceError('forbidden', 'Only an approver can change approved leave.');
        if (!data.reason || data.reason.length < 3)
          throw new LeaveServiceError('invalid', 'A reason is needed to change approved leave.');
      }
      if (status === 'approved' && current.status !== 'approved' && !approver)
        throw new LeaveServiceError('forbidden', 'Only an approver can approve leave.');
      let overLimit = false;
      let overrideReason: string | null = null;
      if (status !== 'cancelled') {
        const result = await runCheck(client, staff, startsOn, endsOn, id);
        if (result.needsApproval) {
          if (!approver)
            throw new LeaveServiceError(
              'over-limit',
              'Another person of the same team role is off then, or the days left are not enough. Ask an approver.',
            );
          if (!data.overrideReason || data.overrideReason.length < 3)
            throw new LeaveServiceError(
              'over-limit',
              'A reason is needed to approve past the limit.',
            );
          status = 'approved';
          overLimit = true;
          overrideReason = data.overrideReason;
        }
      }
      if (status === 'approved' && !overLimit) {
        overLimit = current.overLimit && !datesChanged;
        overrideReason = overLimit ? current.overrideReason : null;
      }
      await updateLeave(client, id, {
        startsOn,
        endsOn,
        status,
        note: data.note === undefined ? current.note : data.note || null,
        overLimit,
        overrideReason,
        approverProfileId:
          status === 'approved' && current.status !== 'approved' ? auth.profileId : null,
      });
      await insertAuditEvent(client, {
        actorProfileId: auth.profileId,
        action: status === 'cancelled' ? 'leave.cancelled' : 'leave.updated',
        targetType: 'staff_leave',
        targetId: id,
        metadata: {
          staff: staff.name,
          from: { startsOn: current.startsOn, endsOn: current.endsOn, status: current.status },
          to: { startsOn, endsOn, status },
          reason: data.reason ?? null,
          overrideReason,
        },
        requestId,
      });
      return (await findLeave(client, id))!;
    });
  }

  async function downloadPlanner(auth: ApplicationAuth, year: number) {
    const data = await planner(auth, year);
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(`Leave ${year}`);
    sheet.columns = [
      { header: 'Staff', key: 'name', width: 26 },
      { header: 'Team role', key: 'role', width: 24 },
      { header: 'Entitled', key: 'entitled', width: 10 },
      { header: 'Planned', key: 'planned', width: 10 },
      { header: 'Left', key: 'left', width: 10 },
      { header: 'From', key: 'from', width: 14 },
      { header: 'To', key: 'to', width: 14 },
      { header: 'Days', key: 'days', width: 8 },
      { header: 'Status', key: 'status', width: 12 },
      { header: 'Approved past limit', key: 'over', width: 20 },
      { header: 'Reason', key: 'reason', width: 36 },
    ];
    sheet.getRow(1).font = { bold: true };
    for (const s of data.staff) {
      const base = {
        name: s.name,
        role: s.roleLabel,
        entitled: s.entitled,
        planned: s.planned,
        left: s.left,
      };
      if (!s.leaves.length) sheet.addRow(base);
      for (const l of s.leaves)
        sheet.addRow({
          ...base,
          from: l.startsOn,
          to: l.endsOn,
          days: l.days,
          status: l.taken ? 'Taken' : l.status === 'approved' ? 'Approved' : 'Planned',
          over: l.overLimit ? 'Yes' : '',
          reason: l.overrideReason ?? '',
        });
    }
    return {
      fileName: `Leave_planner_${year}.xlsx`,
      buffer: Buffer.from(await dayFirst(workbook).xlsx.writeBuffer()),
    };
  }

  // ---- Service staff list and role limits (leave_planner.manage)
  async function staffMaster() {
    const client = await pool.connect();
    try {
      return {
        staff: (await listServiceStaff(client)).map((s) => ({
          ...s,
          roleLabel: ROLE_LABELS[s.teamRole],
        })),
        limits: await readRoleLimits(client),
        logins: await listLoginOptions(client),
        technicians: await listTechnicianOptions(client),
      };
    } finally {
      client.release();
    }
  }
  function staffInput(data: ReturnType<typeof leaveStaffSchema.parse>): ServiceStaffInput {
    return {
      name: data.name,
      teamRole: data.teamRole,
      profileId: data.profileId ?? null,
      technicianId: data.technicianId ?? null,
      joinedOn: data.joinedOn ?? null,
      annualLeaveDays: data.annualLeaveDays ?? 30,
      managementOnly: data.managementOnly ?? false,
      active: data.active ?? true,
    };
  }
  async function saveStaff(
    auth: ApplicationAuth,
    id: string | null,
    input: unknown,
    requestId: string = randomUUID(),
  ) {
    const data = leaveStaffSchema.parse(input);
    try {
      return await withTransaction(pool, async (client) => {
        if (id && !(await findServiceStaff(client, id)))
          throw new LeaveServiceError('not-found', 'Staff member not found.');
        const record = staffInput(data);
        const savedId = id ?? (await insertServiceStaff(client, record));
        if (id) await updateServiceStaff(client, id, record);
        await insertAuditEvent(client, {
          actorProfileId: auth.profileId,
          action: id ? 'leave.staff_updated' : 'leave.staff_created',
          targetType: 'service_staff',
          targetId: savedId,
          metadata: { name: data.name, teamRole: data.teamRole },
          requestId,
        });
        return (await findServiceStaff(client, savedId))!;
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505')
        throw new LeaveServiceError(
          'invalid',
          'That login or technician record is already linked to another staff member.',
        );
      throw error;
    }
  }
  async function saveLimits(
    auth: ApplicationAuth,
    input: unknown,
    requestId: string = randomUUID(),
  ) {
    const data = leaveLimitsSchema.parse(input);
    return withTransaction(pool, async (client) => {
      await saveRoleLimits(client, data.limits as Record<string, number>);
      await insertAuditEvent(client, {
        actorProfileId: auth.profileId,
        action: 'leave.limits_updated',
        targetType: 'leave_role_limits',
        metadata: data.limits,
        requestId,
      });
      return readRoleLimits(client);
    });
  }
  async function me(auth: ApplicationAuth) {
    const client = await pool.connect();
    try {
      return await findServiceStaffByProfile(client, auth.profileId);
    } finally {
      client.release();
    }
  }

  return {
    planner,
    check,
    create,
    update,
    downloadPlanner,
    staffMaster,
    saveStaff,
    saveLimits,
    me,
  };
}
export type LeaveService = ReturnType<typeof createLeaveService>;
export type { StaffLeaveRecord };
