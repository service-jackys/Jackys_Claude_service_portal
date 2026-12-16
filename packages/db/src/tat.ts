import type { PoolClient } from 'pg';
import {
  DEFAULT_CALENDAR,
  DEFAULT_TARGETS,
  expandHolidayRange,
  type TatCalendar,
  type TatTargets,
} from './tat-engine.js';

// Database side of the working-day TAT (mod #399). The counting itself is in tat-engine.ts.

export type TatSettings = {
  calendar: TatCalendar;
  targets: TatTargets;
  backdateFlagDays: number;
  holidays: { name: string; from: string; to: string }[];
};

const KEYS = [
  'tat_target_days',
  'tat_late_days',
  'tat_appointment_green_days',
  'tat_hold_green_days',
  'tat_backdate_flag_days',
  'tat_days_off',
  'tat_holidays',
];

export async function loadTatSettings(client: PoolClient): Promise<TatSettings> {
  const result = await client.query<{ key: string; value: unknown }>(
    'SELECT key, value FROM revenue_settings WHERE key = ANY($1)',
    [KEYS],
  );
  const map = new Map(result.rows.map((r) => [r.key, r.value]));
  const num = (key: string, fallback: number) => {
    const n = Number(map.get(key));
    return Number.isFinite(n) ? n : fallback;
  };
  const daysOffRaw = map.get('tat_days_off');
  const daysOff = Array.isArray(daysOffRaw)
    ? daysOffRaw.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
    : DEFAULT_CALENDAR.daysOff;
  const holidaysRaw = map.get('tat_holidays');
  const holidays = (Array.isArray(holidaysRaw) ? holidaysRaw : [])
    .map((h: { name?: unknown; from?: unknown; to?: unknown }) => ({
      name: String(h.name ?? ''),
      from: String(h.from ?? ''),
      to: String(h.to ?? h.from ?? ''),
    }))
    .filter((h) => /^\d{4}-\d{2}-\d{2}$/.test(h.from) && /^\d{4}-\d{2}-\d{2}$/.test(h.to));
  return {
    calendar: {
      daysOff,
      holidays: holidays.flatMap((h) => expandHolidayRange(h.from, h.to)),
    },
    targets: {
      appointmentGreen: num('tat_appointment_green_days', DEFAULT_TARGETS.appointmentGreen),
      jobGreen: num('tat_target_days', DEFAULT_TARGETS.jobGreen),
      jobAmber: num('tat_late_days', DEFAULT_TARGETS.jobAmber),
      holdGreen: num('tat_hold_green_days', DEFAULT_TARGETS.holdGreen),
    },
    backdateFlagDays: num('tat_backdate_flag_days', 3),
    holidays,
  };
}

/** Dubai calendar date a job entered its current pending status (the start of its pause). */
export async function pausedOnFor(
  client: PoolClient,
  jobCardId: string,
  status: string,
): Promise<string> {
  const result = await client.query<{ day: string }>(
    `SELECT COALESCE(
       (SELECT (timezone('Asia/Dubai', h.changed_at))::date::text
          FROM service_job_card_status_history h
         WHERE h.job_card_id = $1 AND h.to_status = $2
         ORDER BY h.changed_at DESC, h.id DESC LIMIT 1),
       (SELECT (timezone('Asia/Dubai', j.updated_at))::date::text
          FROM service_job_cards j WHERE j.id = $1)
     ) AS day`,
    [jobCardId, status],
  );
  return result.rows[0]!.day;
}

export type PendingExitRecord = {
  jobCardId: string;
  historyId: string | null;
  fromStatus: string;
  toStatus: string;
  pausedOn: string;
  eventDate: string;
  remark: string;
  approvalMethod?: string | null;
  createdBy: string | null;
};

export async function insertPendingExit(client: PoolClient, r: PendingExitRecord): Promise<void> {
  await client.query(
    `INSERT INTO service_job_card_tat_events
       (job_card_id, history_id, from_status, to_status, paused_on, event_date, remark,
        approval_method, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      r.jobCardId,
      r.historyId,
      r.fromStatus,
      r.toStatus,
      r.pausedOn,
      r.eventDate,
      r.remark,
      r.approvalMethod ?? null,
      r.createdBy,
    ],
  );
}

/** Add one line under Service rendered, keeping whatever the technician already wrote. */
export async function appendServiceRendered(
  client: PoolClient,
  jobCardId: string,
  line: string,
): Promise<void> {
  await client.query(
    `UPDATE service_job_cards
        SET service_rendered = concat_ws(E'\\n', NULLIF(btrim(service_rendered), ''), $2::text)
      WHERE id = $1`,
    [jobCardId, line],
  );
}

export function pendingExitLabel(fromStatus: string, toStatus: string): string {
  if (toStatus === 'Rejected' || toStatus === 'Cancelled') return `Customer decision (${toStatus})`;
  return fromStatus === 'Spare pending' ? 'Spare received' : 'Customer approval received';
}
