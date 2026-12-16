import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { z } from 'zod';
import { insertAuditEvent } from '../../../../packages/db/src/audit.js';
import { loadTatSettings } from '../../../../packages/db/src/tat.js';
import { withTransaction } from '../../../../packages/db/src/transaction.js';

// Admin side of the working-day TAT (mod #399): settings, the Mark migrated jobs tool and the
// list of dates that were typed a few days back.

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date as YYYY-MM-DD.');
const days = z.number().int().min(0).max(60);

export const tatSettingsSchema = z
  .object({
    appointmentGreen: days,
    jobGreen: days,
    jobAmber: days,
    holdGreen: days,
    backdateFlagDays: days,
    daysOff: z.array(z.number().int().min(0).max(6)).max(7),
    holidays: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(120),
            from: isoDate,
            to: isoDate,
          })
          .strict(),
      )
      .max(200),
  })
  .strict()
  .refine((v) => v.jobAmber >= v.jobGreen, {
    message: 'The amber limit cannot be lower than the green limit.',
  });

export const migratedSelectionSchema = z
  .object({
    selections: z
      .array(
        z
          .object({
            finalisedOn: isoDate,
            /** Only jobs whose TAT today is above this many calendar days; empty = every job that day. */
            olderThanDays: z.number().int().min(1).max(2000).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(20),
  })
  .strict();

export class TatAdminError extends Error {
  constructor(
    public readonly code: 'invalid',
    message: string,
  ) {
    super(message);
  }
}

// Calendar-day age, as the dashboard has counted it so far. Used only to recognise old records.
const DAY = (expr: string) => `timezone('Asia/Dubai', ${expr})::date`;
const OLD_DAYS = `(${DAY('j.finalized_at')} - COALESCE(${DAY('c.submitted_at')}, ${DAY('j.intake_at')}, j.job_card_date, ${DAY('j.created_at')}))`;
const FROM = `FROM service_job_cards j
   LEFT JOIN appointments a ON a.id = j.appointment_id
   LEFT JOIN complaints c ON c.id = a.complaint_id`;

type Selection = z.infer<typeof migratedSelectionSchema>['selections'][number];

function selectionSql(selections: Selection[], firstParam: number) {
  const params: unknown[] = [];
  const parts = selections.map((s) => {
    params.push(s.finalisedOn);
    const dateParam = firstParam + params.length - 1;
    let sql = `(${DAY('j.finalized_at')} = $${dateParam}::date`;
    if (s.olderThanDays) {
      params.push(s.olderThanDays);
      sql += ` AND ${OLD_DAYS} > $${firstParam + params.length - 1}`;
    }
    return sql + ')';
  });
  return { where: `(${parts.join(' OR ')})`, params };
}

export function createTatAdmin(pool: Pool) {
  async function settings() {
    const client = await pool.connect();
    try {
      const s = await loadTatSettings(client);
      return {
        appointmentGreen: s.targets.appointmentGreen,
        jobGreen: s.targets.jobGreen,
        jobAmber: s.targets.jobAmber,
        holdGreen: s.targets.holdGreen,
        backdateFlagDays: s.backdateFlagDays,
        daysOff: s.calendar.daysOff,
        holidays: s.holidays,
      };
    } finally {
      client.release();
    }
  }

  async function saveSettings(input: unknown, profileId: string) {
    const v = tatSettingsSchema.parse(input ?? {});
    await withTransaction(pool, async (client) => {
      const rows: [string, unknown, string][] = [
        [
          'tat_appointment_green_days',
          v.appointmentGreen,
          'TAT: appointments green up to this many working days.',
        ],
        ['tat_target_days', v.jobGreen, 'TAT: job cards green up to this many working days.'],
        [
          'tat_late_days',
          v.jobAmber,
          'TAT: job cards amber up to this many working days, red above.',
        ],
        ['tat_hold_green_days', v.holdGreen, 'TAT: on hold green up to this many working days.'],
        [
          'tat_backdate_flag_days',
          v.backdateFlagDays,
          'TAT: typed dates this many days back or more are listed for audit.',
        ],
        ['tat_days_off', v.daysOff, 'TAT: weekdays never counted (0 = Sunday).'],
        ['tat_holidays', v.holidays, 'TAT: public holidays never counted.'],
      ];
      for (const [key, value, description] of rows) {
        await client.query(
          `INSERT INTO revenue_settings (key, value, description) VALUES ($1, $2::jsonb, $3)
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
          [key, JSON.stringify(value), description],
        );
      }
      await insertAuditEvent(client, {
        actorProfileId: profileId,
        action: 'tat_settings.updated',
        targetType: 'tat_settings',
        targetId: '1',
        metadata: v,
        requestId: randomUUID(),
      });
    });
    return settings();
  }

  /** Days when many completed jobs were finalised together: likely a migration, offered as a suggestion. */
  async function migratedGroups() {
    const client = await pool.connect();
    try {
      const r = await client.query<{
        finalisedOn: string;
        total: string;
        unmarked: string;
        old: string;
        oldUnmarked: string;
        avgDays: string;
      }>(
        `SELECT ${DAY('j.finalized_at')}::text AS "finalisedOn",
                count(*)::text AS total,
                count(*) FILTER (WHERE NOT j.migrated)::text AS unmarked,
                count(*) FILTER (WHERE ${OLD_DAYS} > 30)::text AS old,
                count(*) FILTER (WHERE ${OLD_DAYS} > 30 AND NOT j.migrated)::text AS "oldUnmarked",
                round(avg(${OLD_DAYS}), 1)::text AS "avgDays"
         ${FROM}
         WHERE j.status = 'Completed' AND j.finalized_at IS NOT NULL
           AND j.finalized_at >= now() - interval '120 days'
         GROUP BY 1 ORDER BY 1 DESC`,
      );
      return {
        groups: r.rows
          .map((row) => ({
            finalisedOn: row.finalisedOn,
            total: Number(row.total),
            unmarked: Number(row.unmarked),
            oldCount: Number(row.old),
            oldUnmarked: Number(row.oldUnmarked),
            avgDays: Number(row.avgDays),
          }))
          .filter((g) => g.total >= 20 || g.oldCount >= 5)
          .map((g) => ({
            ...g,
            // A whole day of old records is a bulk import; a few old ones among new work are not.
            suggestion: g.total >= 20 ? 'all' : 'older-than-30',
          })),
      };
    } finally {
      client.release();
    }
  }

  async function migratedPreview(input: unknown) {
    const { selections } = migratedSelectionSchema.parse(input ?? {});
    const client = await pool.connect();
    try {
      const { where, params } = selectionSql(selections, 1);
      const rows = await client.query<{
        reference: string;
        customerType: string | null;
        finalisedOn: string;
        days: number;
        migrated: boolean;
      }>(
        `SELECT j.job_card_reference AS reference, j.customer_type AS "customerType",
                ${DAY('j.finalized_at')}::text AS "finalisedOn", ${OLD_DAYS}::int AS days, j.migrated
         ${FROM}
         WHERE j.status = 'Completed' AND ${where}
         ORDER BY j.finalized_at, j.job_card_reference`,
        params,
      );
      const stats = await client.query<{
        n: string;
        avg: string | null;
        ontime: string;
        n2: string;
        avg2: string | null;
        ontime2: string;
      }>(
        `WITH t AS (
           SELECT ${OLD_DAYS}::int AS days, j.migrated, (${where}) AS picked
           ${FROM}
           WHERE j.status = 'Completed' AND j.finalized_at >= now() - interval '30 days'
         )
         SELECT count(*) FILTER (WHERE NOT migrated)::text AS n,
                avg(days) FILTER (WHERE NOT migrated)::text AS avg,
                count(*) FILTER (WHERE NOT migrated AND days <= 3)::text AS ontime,
                count(*) FILTER (WHERE NOT migrated AND NOT picked)::text AS n2,
                avg(days) FILTER (WHERE NOT migrated AND NOT picked)::text AS avg2,
                count(*) FILTER (WHERE NOT migrated AND NOT picked AND days <= 3)::text AS ontime2
         FROM t`,
        params,
      );
      const s = stats.rows[0]!;
      const pct = (a: string, n: string) =>
        Number(n) ? Math.round((Number(a) / Number(n)) * 100) : null;
      const round = (v: string | null) => (v === null ? null : Math.round(Number(v) * 10) / 10);
      return {
        count: rows.rows.length,
        alreadyMarked: rows.rows.filter((r) => r.migrated).length,
        sample: rows.rows.filter((r) => !r.migrated).slice(0, 5),
        before: { jobs: Number(s.n), avgDays: round(s.avg), onTimePercent: pct(s.ontime, s.n) },
        after: { jobs: Number(s.n2), avgDays: round(s.avg2), onTimePercent: pct(s.ontime2, s.n2) },
      };
    } finally {
      client.release();
    }
  }

  async function migratedApply(input: unknown, profileId: string, undo = false) {
    const { selections } = migratedSelectionSchema.parse(input ?? {});
    return withTransaction(pool, async (client) => {
      const { where, params } = selectionSql(selections, 4);
      const result = await client.query<{ id: string }>(
        `UPDATE service_job_cards j
            SET migrated = $1,
                migrated_at = CASE WHEN $1 THEN now() ELSE NULL END,
                migrated_by = CASE WHEN $1 THEN $2::bigint ELSE NULL END
           FROM (SELECT j.id ${FROM}
                  WHERE j.status = 'Completed' AND j.migrated = $3::boolean AND ${where}) pick
          WHERE j.id = pick.id
        RETURNING j.id::text AS id`,
        [!undo, profileId, undo, ...params],
      );
      await insertAuditEvent(client, {
        actorProfileId: profileId,
        action: undo ? 'job_card.migrated_unmarked' : 'job_card.migrated_marked',
        targetType: 'service_job_card',
        targetId: 'bulk',
        metadata: { selections, count: result.rows.length },
        requestId: randomUUID(),
      });
      return { changed: result.rows.length };
    });
  }

  /** Dates typed this many days back or more when a job left a pending status. */
  async function audit() {
    const client = await pool.connect();
    try {
      const s = await loadTatSettings(client);
      const r = await client.query(
        `SELECT j.job_card_reference AS "jobCard", e.from_status AS "fromStatus", e.to_status AS "toStatus",
                e.event_date::text AS "typedDate", ${DAY('e.created_at')}::text AS "enteredOn",
                (${DAY('e.created_at')} - e.event_date)::int AS "daysBack",
                e.remark, p.display_name AS "enteredBy"
           FROM service_job_card_tat_events e
           JOIN service_job_cards j ON j.id = e.job_card_id
           LEFT JOIN profiles p ON p.id = e.created_by
          WHERE (${DAY('e.created_at')} - e.event_date) >= $1
          ORDER BY e.created_at DESC LIMIT 200`,
        [s.backdateFlagDays],
      );
      return { flagDays: s.backdateFlagDays, entries: r.rows };
    } finally {
      client.release();
    }
  }

  return { settings, saveSettings, migratedGroups, migratedPreview, migratedApply, audit };
}

export type TatAdmin = ReturnType<typeof createTatAdmin>;
