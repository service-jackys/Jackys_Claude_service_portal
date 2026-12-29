// Modification #449: a visit cannot be booked for, or moved to, a day that has passed,
// unless the user holds appointments.backdate. "Today" is the date in Dubai.
export const BACKDATE_PERMISSION = 'appointments.backdate';
export const PAST_DATE_MESSAGE = 'Appointment date cannot be earlier than today.';

export function dubaiToday(now: Date = new Date()): string {
  return now.toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });
}

export function isPastBookingDate(date: string, now: Date = new Date()): boolean {
  return date < dubaiToday(now);
}

export function mayBackdate(permissions: readonly string[]): boolean {
  return permissions.includes('*') || permissions.includes(BACKDATE_PERMISSION);
}
