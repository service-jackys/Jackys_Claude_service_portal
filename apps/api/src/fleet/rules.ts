// Maintenance and document status for a vehicle. Pure functions: dates are 'YYYY-MM-DD' strings.
// Intervals as set by the Service Head on 24 Dec 2026.

export const DUE_SOON_KM = 500;
export const DUE_SOON_DAYS = 14;
export const DOCUMENT_WARNING_DAYS = 60;

export type Level = 'red' | 'amber' | 'green' | 'none';
export type Status = { level: Level; label: string };
export type ServiceLike = { servicedOn: string; km: number | null; items: string[] };

type Rule = { key: string; label: string; interval: string; km?: number; months?: number };

const RULES: Rule[] = [
  {
    key: 'engine_oil',
    label: 'Engine oil and filter',
    interval: '10,000 km or 6 months',
    km: 10000,
    months: 6,
  },
  {
    key: 'filters',
    label: 'Air and cabin filters',
    interval: '10,000 km or 1 year',
    km: 10000,
    months: 12,
  },
  { key: 'fuel_filter', label: 'Diesel fuel filter', interval: '30,000 km', km: 30000 },
  { key: 'brakes', label: 'Brakes', interval: 'Check at every service' },
  { key: 'ac', label: 'AC and cooling', interval: 'Every April' },
  { key: 'battery', label: 'Battery', interval: 'Test every year', months: 12 },
  {
    key: 'tyre_rotation',
    label: 'Tyre rotation',
    interval: 'Every 10,000 km',
    km: 10000,
  },
  {
    key: 'tyre_replacement',
    label: 'Tyre replacement',
    interval: 'At 1.6 mm tread or 5 years',
    months: 60,
  },
];

export type MaintenanceRow = {
  key: string;
  label: string;
  interval: string;
  lastOn: string | null;
  lastKm: number | null;
  nextOn: string | null;
  nextKm: number | null;
  status: Status;
  /** For the combined tyre row: whether the last work was a rotation or new tyres. */
  lastWhat?: string;
};

const DAY = 86_400_000;
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY);

export function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
}

/** AC is due by the end of April. Work done from March on counts for that year. */
export function nextAcDue(lastOn: string): string {
  const [year, month] = lastOn.split('-').map(Number);
  return `${month >= 3 ? year + 1 : year}-04-30`;
}

const plural = (n: number) => (n === 1 ? 'day' : 'days');

function dueStatus(
  nextOn: string | null,
  nextKm: number | null,
  currentKm: number | null,
  today: string,
): Status {
  const kmLeft = nextKm !== null && currentKm !== null ? nextKm - currentKm : null;
  const daysLeft = nextOn ? daysBetween(today, nextOn) : null;
  if (kmLeft !== null && kmLeft < 0)
    return { level: 'red', label: `Overdue ${(-kmLeft).toLocaleString('en-US')} km` };
  if (daysLeft !== null && daysLeft < 0)
    return { level: 'red', label: `Overdue ${-daysLeft} ${plural(-daysLeft)}` };
  if (kmLeft !== null && kmLeft <= DUE_SOON_KM)
    return { level: 'amber', label: `Due in ${kmLeft.toLocaleString('en-US')} km` };
  if (daysLeft !== null && daysLeft <= DUE_SOON_DAYS)
    return { level: 'amber', label: `Due in ${daysLeft} ${plural(daysLeft)}` };
  if (kmLeft === null && daysLeft === null) return { level: 'none', label: 'Km not entered' };
  return { level: 'green', label: 'OK' };
}

/** One row per maintenance item. `services` must be newest first. */
export function maintenanceRows(
  services: ServiceLike[],
  currentKm: number | null,
  today: string,
): MaintenanceRow[] {
  const rows: MaintenanceRow[] = RULES.map((rule) => {
    const last = services.find((service) => service.items.includes(rule.key));
    const row: MaintenanceRow = {
      key: rule.key,
      label: rule.label,
      interval: rule.interval,
      lastOn: last?.servicedOn ?? null,
      lastKm: last?.km ?? null,
      nextOn: null,
      nextKm: null,
      status: { level: 'none', label: 'Not entered' },
    };
    if (!last) return row;
    if (rule.key === 'brakes') {
      row.status =
        services[0] === last
          ? { level: 'green', label: 'OK' }
          : { level: 'amber', label: 'Check at next service' };
      return row;
    }
    if (rule.key === 'ac') row.nextOn = nextAcDue(last.servicedOn);
    else if (rule.months) row.nextOn = addMonths(last.servicedOn, rule.months);
    if (rule.km && last.km !== null) row.nextKm = last.km + rule.km;
    row.status = dueStatus(row.nextOn, row.nextKm, currentKm, today);
    return row;
  });
  const rotation = rows.find((r) => r.key === 'tyre_rotation')!;
  const replacement = rows.find((r) => r.key === 'tyre_replacement')!;
  return [
    ...rows.filter((r) => r !== rotation && r !== replacement),
    tyreRow(rotation, replacement),
  ];
}

/** Rotation and replacement show as one "Tyres" row, carrying the more urgent of the two. */
function tyreRow(rotation: MaintenanceRow, replacement: MaintenanceRow): MaintenanceRow {
  const rank = { red: 0, amber: 1, green: 2, none: 3 };
  const urgent =
    rank[replacement.status.level] < rank[rotation.status.level] ? replacement : rotation;
  const what = urgent === rotation ? 'Rotation' : 'Replacement';
  // New tyres also count as a rotation when they are the later of the two.
  const last =
    replacement.lastOn && replacement.lastOn >= (rotation.lastOn ?? '') ? replacement : rotation;
  const status =
    urgent.status.level === 'red' || urgent.status.level === 'amber'
      ? { level: urgent.status.level, label: `${what} ${urgent.status.label.toLowerCase()}` }
      : urgent.status;
  return {
    key: 'tyres',
    label: 'Tyres',
    interval: 'Rotate 10,000 km · 1.6 mm or 5 years',
    lastOn: last.lastOn,
    lastKm: last.lastKm,
    lastWhat: last.lastOn ? (last === rotation ? 'Rotated' : 'Replaced') : undefined,
    nextKm: rotation.nextKm,
    nextOn: replacement.nextOn,
    status,
  };
}

export function expiryStatus(expiry: string | null, today: string): Status {
  if (!expiry) return { level: 'none', label: 'Not entered' };
  const days = daysBetween(today, expiry);
  if (days < 0) return { level: 'red', label: 'Expired' };
  if (days <= DOCUMENT_WARNING_DAYS)
    return { level: 'amber', label: `Renewal in ${days} ${plural(days)}` };
  return { level: 'green', label: 'OK' };
}

/** The one pill shown for a vehicle: the most urgent thing about it. */
export function vehicleStatus(rows: MaintenanceRow[], documents: Status[]): Status {
  if (rows.some((r) => r.status.level === 'red')) return { level: 'red', label: 'Service overdue' };
  const expired = documents.find((s) => s.level === 'red');
  if (expired) return { level: 'red', label: 'Document expired' };
  if (rows.some((r) => r.status.level === 'amber')) return { level: 'amber', label: 'Due soon' };
  const renewal = documents.find((s) => s.level === 'amber');
  if (renewal) return renewal;
  if (rows.every((r) => r.status.level === 'none') || documents.some((s) => s.level === 'none'))
    return { level: 'none', label: 'Details missing' };
  return { level: 'green', label: 'OK' };
}

export function licenceStatus(expiry: string | null, today: string): Status {
  if (!expiry) return { level: 'none', label: 'Not entered' };
  const days = daysBetween(today, expiry);
  if (days < 0) return { level: 'red', label: 'Expired' };
  if (days <= DOCUMENT_WARNING_DAYS)
    return { level: 'amber', label: `Expires in ${days} ${plural(days)}` };
  return { level: 'green', label: 'Valid' };
}
