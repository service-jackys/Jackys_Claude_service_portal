import type { PoolClient } from 'pg';
import {
  computeTat,
  eventsFromHistory,
  stateOfJobStatus,
  workingDaysBetween,
  type TatEvent,
  type TatResult,
  type TatState,
} from './tat-engine.js';
import { loadTatSettings, type TatSettings } from './tat.js';

// Working-day TAT for many job cards at once (mod #400): the dashboard, the board and the
// Service Job Cards report all read it from here, so they cannot disagree. The counting is in
// tat-engine.ts; this file only gathers each job's start day and status history.

const DAY = (expr: string) => `timezone('Asia/Dubai', ${expr})::date::text`;

export type JobTat = TatResult & {
  id: string;
  /** Day the clock started (the appointment visit date, or the day the job card was created). */
  start: string;
  /** Day the count ends: the finalised day for a finished job, otherwise today. */
  end: string;
  migrated: boolean;
  cancelled: boolean;
  /** The job card is finalised (Completed): its TAT is final. */
  finished: boolean;
  /** The pending status the job waits in, and the Status remark (else the last remark entered). */
  waitingFor: string | null;
  lastRemark: string | null;
};

type JobRow = {
  id: string;
  status: string;
  finalStatus: string | null;
  migrated: boolean;
  visit: string | null;
  created: string;
  updated: string;
  finalized: string | null;
  statusRemark: string | null;
};

export function dubaiToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date());
}

/** Working days from a visit date to today for an appointment still open; 0 before the visit. */
export function appointmentDays(visit: string, today: string, settings: TatSettings): number {
  return visit >= today ? 0 : workingDaysBetween(visit, today, settings.calendar);
}

export async function loadJobTat(
  client: PoolClient,
  filter: { sql: string; params: unknown[] },
  settings?: TatSettings,
): Promise<{ jobs: Map<string, JobTat>; settings: TatSettings; today: string }> {
  const s = settings ?? (await loadTatSettings(client));
  const today = dubaiToday();
  const rows = await client.query<JobRow>(
    `SELECT j.id::text AS id, j.status, j.job_final_status AS "finalStatus", j.migrated,
            a.appointment_date::text AS visit, ${DAY('j.created_at')} AS created,
            ${DAY('j.updated_at')} AS updated, ${DAY('j.finalized_at')} AS finalized,
            j.status_remark AS "statusRemark"
       FROM service_job_cards j
       LEFT JOIN appointments a ON a.id = j.appointment_id
      WHERE ${filter.sql}`,
    filter.params,
  );
  const jobs = new Map<string, JobTat>();
  if (rows.rows.length === 0) return { jobs, settings: s, today };
  const history = await client.query<{
    jobId: string;
    fromStatus: string | null;
    toStatus: string;
    changedOn: string;
    typedOn: string | null;
    remark: string | null;
  }>(
    `SELECT h.job_card_id::text AS "jobId", h.from_status AS "fromStatus", h.to_status AS "toStatus", ${DAY('h.changed_at')} AS "changedOn",
            e.event_date::text AS "typedOn", e.remark
       FROM service_job_card_status_history h
       LEFT JOIN service_job_card_tat_events e ON e.history_id = h.id
      WHERE h.job_card_id = ANY($1::bigint[])
      ORDER BY h.changed_at, h.id`,
    [rows.rows.map((r) => r.id)],
  );
  const byJob = new Map<string, typeof history.rows>();
  for (const row of history.rows) {
    const list = byJob.get(row.jobId) ?? [];
    list.push(row);
    byJob.set(row.jobId, list);
  }
  for (const row of rows.rows) {
    const start = row.visit ?? row.created;
    const finished = row.status === 'Completed' && row.finalized !== null;
    const end = finished ? row.finalized! : today;
    const rowsOfJob = byJob.get(row.id) ?? [];
    let events: TatEvent[] = eventsFromHistory(rowsOfJob);
    if (events.length === 0) {
      // No recorded history (older jobs): a job already paused starts its pause on its last change.
      const state: TatState | null = stateOfJobStatus(row.finalStatus);
      // A job whose only record is its creation was never moved: it has been in that status since the start.
      if (state === 'hold' || state === 'stop')
        events = [{ on: rowsOfJob.length > 0 ? start : row.updated, state }];
    }
    // A job that was created in a pending status (for example from a quotation) is paused from the
    // start: the first recorded change tells which status it came from.
    const firstMapped = rowsOfJob.find((r) => stateOfJobStatus(r.toStatus));
    const initial: TatState = (firstMapped && stateOfJobStatus(firstMapped.fromStatus)) || 'run';
    const result = computeTat({
      start,
      events: [{ on: start, state: initial }, ...events],
      today: end < start ? start : end,
      calendar: s.calendar,
    });
    const lastRemark =
      row.statusRemark?.trim() || ([...rowsOfJob].reverse().find((r) => r.remark)?.remark ?? null);
    jobs.set(row.id, {
      ...result,
      id: row.id,
      start,
      end,
      migrated: row.migrated,
      cancelled: row.status === 'Cancelled' || row.finalStatus === 'Cancelled',
      finished,
      waitingFor: result.state === 'hold' ? row.finalStatus : null,
      lastRemark,
    });
  }
  return { jobs, settings: s, today };
}
