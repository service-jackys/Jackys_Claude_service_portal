// Turnaround time (TAT) engine. Pure functions, no database access, so the dashboard, the reports
// and the Excel download all count a job the same way.
//
// Rules (agreed 16 Dec 2026, see Project doc plan-tat-logic-2026-12-16):
//  - One clock per job. It starts on the start date (appointment visit date, or job card creation
//    for a walk-in). The start day itself is day 0.
//  - Only days in WIP count. Spare pending and Customer approval pending pause the clock (the
//    paused working days are reported as "days on hold"). BER, Rejected, Repair Completed and
//    Cancelled stop it.
//  - Days off (Sunday by default) and public holidays are never counted, in either number.
//  - A day counts when the job was in WIP at the START of that day, i.e. after the last event of the
//    day before. A status change on a day therefore takes effect from the next day.

export type TatState = 'run' | 'hold' | 'stop';

export type TatCalendar = {
  /** Weekdays that are never counted, 0 = Sunday ... 6 = Saturday. */
  daysOff: number[];
  /** Public holidays as ISO dates (YYYY-MM-DD), already expanded from ranges. */
  holidays: string[];
};

export type TatEvent = { on: string; state: TatState };

export type TatResult = {
  /** Working days spent in WIP (the TAT). */
  workingDays: number;
  /** Working days spent on hold. */
  holdDays: number;
  /** State today (or at the end date). */
  state: TatState;
  /** ISO date the current hold started, when on hold. */
  holdSince: string | null;
};

export const DEFAULT_CALENDAR: TatCalendar = { daysOff: [0], holidays: [] };

const MS_DAY = 86_400_000;

export function isoToDay(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round(Date.UTC(y!, m! - 1, d!) / MS_DAY);
}

export function dayToIso(day: number): string {
  return new Date(day * MS_DAY).toISOString().slice(0, 10);
}

/** Every date from `from` to `to` inclusive, so an Admin can store a holiday as one range. */
export function expandHolidayRange(from: string, to?: string | null): string[] {
  const a = isoToDay(from);
  const b = to ? isoToDay(to) : a;
  const out: string[] = [];
  for (let d = a; d <= Math.max(a, b); d += 1) out.push(dayToIso(d));
  return out;
}

export function isWorkingDay(
  day: number,
  calendar: TatCalendar,
  holidaySet?: Set<string>,
): boolean {
  // 1970-01-01 (day 0) was a Thursday (4).
  const weekday = (((day + 4) % 7) + 7) % 7;
  if (calendar.daysOff.includes(weekday)) return false;
  return !(holidaySet ?? new Set(calendar.holidays)).has(dayToIso(day));
}

/** Working days after `from` up to and including `to` (the start day is day 0). */
export function workingDaysBetween(from: string, to: string, calendar: TatCalendar): number {
  const holidays = new Set(calendar.holidays);
  let n = 0;
  for (let d = isoToDay(from) + 1; d <= isoToDay(to); d += 1) {
    if (isWorkingDay(d, calendar, holidays)) n += 1;
  }
  return n;
}

export function computeTat(input: {
  start: string;
  events: TatEvent[];
  today: string;
  calendar?: TatCalendar;
}): TatResult {
  const calendar = input.calendar ?? DEFAULT_CALENDAR;
  const holidays = new Set(calendar.holidays);
  const startDay = isoToDay(input.start);
  const endDay = isoToDay(input.today);
  // Events on or before the start day set the starting state; later ones are applied in date order.
  const sorted = [...input.events].sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0));
  let state: TatState = 'run';
  let holdSinceDay: number | null = null;
  let i = 0;
  const apply = (upToDay: number) => {
    while (i < sorted.length && isoToDay(sorted[i]!.on) <= upToDay) {
      const next = sorted[i]!;
      if (next.state === 'hold' && state !== 'hold') holdSinceDay = isoToDay(next.on);
      if (next.state !== 'hold') holdSinceDay = null;
      state = next.state;
      i += 1;
    }
  };
  apply(startDay);
  let workingDays = 0;
  let holdDays = 0;
  for (let d = startDay + 1; d <= endDay; d += 1) {
    // State at the start of day d is the state after day d-1 (already applied).
    if (isWorkingDay(d, calendar, holidays)) {
      if (state === 'run') workingDays += 1;
      else if (state === 'hold') holdDays += 1;
    }
    apply(d);
  }
  // Events dated after today (a typed date cannot be in the future, but be safe) are ignored.
  return {
    workingDays,
    holdDays,
    state,
    holdSince: holdSinceDay === null ? null : dayToIso(holdSinceDay),
  };
}

const HOLD_STATUSES = ['Spare pending', 'Customer approval pending'];
const STOP_STATUSES = ['BER', 'Rejected', 'Repair Completed', 'Cancelled'];

/** Map a job status to a clock state. Anything else (for example Delivered, Open) is not a clock change. */
export function stateOfJobStatus(status: string | null | undefined): TatState | null {
  if (!status) return null;
  if (status === 'WIP') return 'run';
  if (HOLD_STATUSES.includes(status)) return 'hold';
  if (STOP_STATUSES.includes(status)) return 'stop';
  return null;
}

export type TatHistoryRow = {
  toStatus: string;
  /** Dubai calendar date of the status change (YYYY-MM-DD). */
  changedOn: string;
  /** Date typed in the "leaving a pending status" question, when there is one. */
  typedOn?: string | null;
};

/** Turn the status history (oldest first) into clock events. */
export function eventsFromHistory(rows: TatHistoryRow[]): TatEvent[] {
  const events: TatEvent[] = [];
  for (const row of rows) {
    const state = stateOfJobStatus(row.toStatus);
    if (!state) continue;
    events.push({ on: row.typedOn ?? row.changedOn, state });
  }
  return events;
}

export type TatColour = 'green' | 'amber' | 'red';

export type TatTargets = {
  appointmentGreen: number;
  jobGreen: number;
  jobAmber: number;
  holdGreen: number;
};

export const DEFAULT_TARGETS: TatTargets = {
  appointmentGreen: 3,
  jobGreen: 3,
  jobAmber: 5,
  holdGreen: 5,
};

export function appointmentColour(days: number, t: TatTargets = DEFAULT_TARGETS): TatColour {
  return days <= t.appointmentGreen ? 'green' : 'red';
}

export function jobColour(days: number, t: TatTargets = DEFAULT_TARGETS): TatColour {
  if (days <= t.jobGreen) return 'green';
  return days <= t.jobAmber ? 'amber' : 'red';
}

export function holdColour(days: number, t: TatTargets = DEFAULT_TARGETS): TatColour {
  return days <= t.holdGreen ? 'green' : 'red';
}
