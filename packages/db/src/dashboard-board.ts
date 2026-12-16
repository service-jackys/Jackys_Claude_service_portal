import type { PoolClient } from 'pg';
import { appointmentColour, holdColour, jobColour } from './tat-engine.js';
import { appointmentDays, loadJobTat, type JobTat } from './tat-jobs.js';
import type { TatSettings } from './tat.js';

// Kanban board for the dashboard: every appointment and service job card that
// is still moving through the service pipeline, one card per case, with its
// turnaround time (TAT) counted in WORKING days (mod #400): job cards count only
// the days spent in WIP, appointments count from the visit date, and Spare pending
// or Customer approval pending pause the clock (tat-engine.ts, tat-jobs.ts).
// Targets are Admin settings (revenue_settings, Admin > Masters > TAT).

export const BOARD_COLUMNS = [
  { key: 'scheduled', label: 'Scheduled', hint: 'Appointment booked' },
  { key: 'on_site', label: 'In progress on site', hint: 'Appointment in progress' },
  {
    key: 'awaiting_job_card',
    label: 'Awaiting job card',
    hint: 'Appointment completed, no job card yet',
  },
  { key: 'jc_open', label: 'Job card open', hint: 'Job card opened, work not started' },
  { key: 'jc_progress', label: 'Job card in progress', hint: 'Work under way' },
  { key: 'done', label: 'Completed (14 days)', hint: 'Job cards completed in the last 14 days' },
] as const;

export type BoardCard = {
  kind: 'appointment' | 'job_card';
  id: string;
  reference: string;
  column: string;
  customerName: string | null;
  item: string | null;
  customerType: string | null;
  warranty: string | null;
  technician: string | null;
  dueDate: string | null;
  ageDays: number;
  source: string | null;
  tat: 'on_track' | 'at_risk' | 'late';
  /** Job cards only: the clock is running (WIP), paused (on hold) or stopped. */
  clock: 'run' | 'hold' | 'stop' | null;
  migrated: boolean;
};

export type HoldRow = {
  id: string;
  reference: string;
  customerName: string | null;
  customerType: string | null;
  item: string | null;
  waitingFor: string;
  since: string | null;
  holdDays: number;
  over: boolean;
  lastRemark: string | null;
};

export type TatBoard = {
  targets: { appointmentGreen: number; jobGreen: number; jobAmber: number; holdGreen: number };
  late: number;
  onHold: { count: number; over: number };
  average: {
    days: number | null;
    onTimePercent: number | null;
    done: number;
    migratedLeftOut: number;
  };
  stages: {
    appointments: { total: number; within: number; over: number };
    jobs: { total: number; green: number; amber: number; red: number };
    hold: { total: number; green: number; red: number };
  };
  holdList: HoldRow[];
};

export type BoardData = {
  thresholds: { target: number; late: number };
  tat: TatBoard;
  columns: {
    key: string;
    label: string;
    hint: string;
    count: number;
    avgDays: number | null;
    late: number;
    cards: BoardCard[];
  }[];
  stats: {
    open: number;
    late: number;
    atRisk: number;
    avgTatDays: number | null;
    onTimePercent: number | null;
    completed30: number;
  };
};

const DAY = (expr: string) => `timezone('Asia/Dubai', ${expr})::date`;
const PER_COLUMN_LIMIT = 60;

export async function getDashboardBoard(client: PoolClient): Promise<BoardData> {
  const tatJobs = await loadJobTat(client, {
    sql: `j.status IN ('Open', 'In Progress')
          OR (j.status = 'Completed' AND j.finalized_at >= now() - interval '30 days')`,
    params: [],
  });
  const settings: TatSettings = tatJobs.settings;
  const targets = settings.targets;
  const limits = { target: targets.jobGreen, late: targets.jobAmber };
  const rows = await client.query<{
    kind: 'appointment' | 'job_card';
    id: string;
    reference: string;
    col: string;
    customerName: string | null;
    item: string | null;
    customerType: string | null;
    warranty: string | null;
    technician: string | null;
    dueDate: string | null;
    ageDays: number;
    source: string | null;
  }>(
    `WITH appt AS (
       SELECT 'appointment'::text AS kind, a.id::text AS id, a.appointment_reference AS reference,
              CASE a.status WHEN 'Scheduled' THEN 'scheduled' WHEN 'In Progress' THEN 'on_site'
                ELSE 'awaiting_job_card' END AS col,
              a.customer_name AS "customerName",
              NULLIF(trim(concat_ws(' ', a.brand, a.model)), '') AS item,
              a.customer_type AS "customerType", a.job_warranty AS warranty,
              tech.name AS technician, a.appointment_date::text AS "dueDate",
              (${DAY('now()')} - ${DAY('COALESCE(c.submitted_at, a.created_at)')})::int AS "ageDays",
              NULL::text AS source
       FROM appointments a
       LEFT JOIN complaints c ON c.id = a.complaint_id
       LEFT JOIN technicians tech ON tech.id = a.technician_id
       WHERE a.status IN ('Scheduled', 'In Progress')
          OR (a.status = 'Completed'
              AND NOT EXISTS (SELECT 1 FROM service_job_cards j WHERE j.appointment_id = a.id))
     ), jc AS (
       SELECT 'job_card'::text, j.id::text, j.job_card_reference,
              CASE j.status WHEN 'Open' THEN 'jc_open' WHEN 'In Progress' THEN 'jc_progress'
                ELSE 'done' END,
              j.customer_name,
              COALESCE(NULLIF(j.item_description, ''),
                       NULLIF(trim(concat_ws(' ', j.brand, j.model_no)), '')),
              COALESCE(j.customer_type, a.customer_type), j.warranty_status,
              j.technician_name, j.delivery_date::text,
              0,
              j.source_type
       FROM service_job_cards j
       LEFT JOIN appointments a ON a.id = j.appointment_id
       WHERE j.status IN ('Open', 'In Progress')
          OR (j.status = 'Completed' AND j.finalized_at >= now() - interval '14 days')
     )
     SELECT * FROM appt UNION ALL SELECT * FROM jc
     ORDER BY reference`,
  );
  type Row = (typeof rows.rows)[number] & {
    tatJob: JobTat | null;
    clock: 'run' | 'hold' | 'stop' | null;
  };
  const withTat: Row[] = rows.rows.map((r) => {
    if (r.kind === 'job_card') {
      const job = tatJobs.jobs.get(r.id) ?? null;
      const days = job ? (job.state === 'hold' ? job.holdDays : job.workingDays) : 0;
      return { ...r, ageDays: days, tatJob: job, clock: job ? job.state : null };
    }
    const days =
      r.col === 'awaiting_job_card'
        ? r.ageDays
        : r.dueDate
          ? appointmentDays(r.dueDate, tatJobs.today, settings)
          : 0;
    return { ...r, ageDays: days, tatJob: null, clock: null };
  });
  withTat.sort((a, b) => b.ageDays - a.ageDays || (a.reference < b.reference ? -1 : 1));

  const tatOf = (r: Row): BoardCard['tat'] => {
    if (r.kind === 'appointment' && r.col !== 'awaiting_job_card') {
      return appointmentColour(r.ageDays, targets) === 'green' ? 'on_track' : 'late';
    }
    if (r.clock === 'hold') return holdColour(r.ageDays, targets) === 'green' ? 'on_track' : 'late';
    const colour = jobColour(r.ageDays, targets);
    return colour === 'green' ? 'on_track' : colour === 'amber' ? 'at_risk' : 'late';
  };
  const columns = BOARD_COLUMNS.map((def) => {
    const all = withTat.filter((r) => r.col === def.key);
    const cards: BoardCard[] = all.slice(0, PER_COLUMN_LIMIT).map((r) => ({
      kind: r.kind,
      id: r.id,
      reference: r.reference,
      column: r.col,
      customerName: r.customerName,
      item: r.item,
      customerType: r.customerType,
      warranty: r.warranty,
      technician: r.technician,
      dueDate: r.dueDate,
      ageDays: r.ageDays,
      source: r.source,
      tat: def.key === 'done' ? (r.ageDays > targets.jobGreen ? 'late' : 'on_track') : tatOf(r),
      clock: r.clock,
      migrated: Boolean(r.tatJob?.migrated),
    }));
    const counted = def.key === 'done' ? all.filter((r) => !r.tatJob?.migrated) : all;
    const days = counted.map((r) => r.ageDays);
    return {
      key: def.key,
      label: def.label,
      hint: def.hint,
      count: all.length,
      avgDays: days.length
        ? Math.round((days.reduce((a, b) => a + b, 0) / days.length) * 10) / 10
        : null,
      late: def.key === 'done' ? 0 : all.filter((r) => tatOf(r) === 'late').length,
      cards,
    };
  });
  const openColumns = columns.filter((c) => c.key !== 'done');

  // Job cards still open: running (WIP) or on hold.
  const openJobs = withTat.filter((r) => r.kind === 'job_card' && r.col !== 'done' && r.tatJob);
  const running = openJobs.filter((r) => r.clock === 'run');
  const held = openJobs.filter((r) => r.clock === 'hold');
  const bandOf = (r: Row) => jobColour(r.ageDays, targets);
  const jobsGreen = running.filter((r) => bandOf(r) === 'green').length;
  const jobsAmber = running.filter((r) => bandOf(r) === 'amber').length;
  const jobsRed = running.length - jobsGreen - jobsAmber;
  const holdGreen = held.filter((r) => holdColour(r.ageDays, targets) === 'green').length;
  const openAppts = withTat.filter(
    (r) => r.kind === 'appointment' && r.col !== 'awaiting_job_card',
  );
  const apptWithin = openAppts.filter(
    (r) => appointmentColour(r.ageDays, targets) === 'green',
  ).length;

  // Finished in the last 30 days, without the migrated jobs and the cancelled ones.
  const finished = [...tatJobs.jobs.values()].filter((j) => j.finished && !j.cancelled);
  const counted = finished.filter((j) => !j.migrated);
  const doneDays = counted.map((j) => j.workingDays);
  const n = doneDays.length;
  const holdList: HoldRow[] = held
    .map((r) => ({
      id: r.id,
      reference: r.reference,
      customerName: r.customerName,
      customerType: r.customerType,
      item: r.item,
      waitingFor: r.tatJob!.waitingFor ?? '',
      since: r.tatJob!.holdSince,
      holdDays: r.tatJob!.holdDays,
      over: holdColour(r.tatJob!.holdDays, targets) === 'red',
      lastRemark: r.tatJob!.lastRemark,
    }))
    .sort((a, b) => b.holdDays - a.holdDays || (a.reference < b.reference ? -1 : 1));
  const round1 = (v: number) => Math.round(v * 10) / 10;
  const late = jobsRed;
  const atRisk = jobsAmber;
  return {
    thresholds: limits,
    columns,
    tat: {
      targets,
      late,
      onHold: { count: held.length, over: held.length - holdGreen },
      average: {
        days: n ? round1(doneDays.reduce((a, b) => a + b, 0) / n) : null,
        onTimePercent: n
          ? Math.round((doneDays.filter((d) => d <= targets.jobGreen).length / n) * 100)
          : null,
        done: n,
        migratedLeftOut: finished.length - n,
      },
      stages: {
        appointments: {
          total: openAppts.length,
          within: apptWithin,
          over: openAppts.length - apptWithin,
        },
        jobs: { total: running.length, green: jobsGreen, amber: jobsAmber, red: jobsRed },
        hold: { total: held.length, green: holdGreen, red: held.length - holdGreen },
      },
      holdList,
    },
    stats: {
      open: openColumns.reduce((t, c) => t + c.count, 0),
      late,
      atRisk,
      avgTatDays: n ? round1(doneDays.reduce((a, b) => a + b, 0) / n) : null,
      onTimePercent: n
        ? Math.round((doneDays.filter((d) => d <= targets.jobGreen).length / n) * 100)
        : null,
      completed30: n,
    },
  };
}
