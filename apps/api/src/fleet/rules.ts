// Maintenance and document status for a vehicle. Pure functions: dates are 'YYYY-MM-DD' strings.
// Intervals come from the plan for the vehicle and fuel type; an admin can change them.

export const DUE_SOON_KM = 500;
export const DUE_SOON_DAYS = 14;
export const DOCUMENT_WARNING_DAYS = 60;

export type Level = 'red' | 'amber' | 'green' | 'none';
export type Status = { level: Level; label: string };
export type ServiceLike = { servicedOn: string; km: number | null; items: string[] };

export type FuelType = 'diesel' | 'petrol';
export type PlanItem = { use: boolean; km: number | null; months: number | null };
export type Plan = Record<string, PlanItem>;

const LABELS: Record<string, string> = {
  engine_oil: 'Engine oil and filter',
  filters: 'Air and cabin filters',
  fuel_filter: 'Diesel fuel filter',
  spark_plugs: 'Spark plugs',
  brakes: 'Brakes',
  ac: 'AC and cooling',
  battery: 'Battery',
  tyre_rotation: 'Tyre rotation',
  tyre_replacement: 'Tyre replacement',
};
export const itemLabel = (key: string) => LABELS[key] ?? key;
/** These two work without a number: brakes at every service, AC every April. */
export const NO_NUMBER_NEEDED = ['brakes', 'ac'];

/** A petrol vehicle has spark plugs where a diesel has its fuel filter. Unknown fuel reads as diesel. */
export const itemKeys = (fuel: FuelType | null) =>
  Object.keys(LABELS).filter((k) => k !== (fuel === 'petrol' ? 'fuel_filter' : 'spark_plugs'));

/** Starting values. Diesel as set by the Service Head; spark plugs are a suggestion to check. */
export function defaultPlan(fuel: FuelType | null): Plan {
  const set = (km: number | null, months: number | null): PlanItem => ({ use: true, km, months });
  const all: Plan = {
    engine_oil: set(10000, 6),
    filters: set(10000, 12),
    fuel_filter: set(30000, null),
    spark_plugs: set(40000, null),
    brakes: set(null, null),
    ac: set(null, null),
    battery: set(null, 12),
    tyre_rotation: set(10000, null),
    tyre_replacement: set(null, 60),
  };
  return Object.fromEntries(itemKeys(fuel).map((k) => [k, all[k]]));
}

/** Later layers win: starting value, then the saved plan, then one vehicle's change. */
export function mergePlan(fuel: FuelType | null, ...layers: (Plan | null | undefined)[]): Plan {
  const base = defaultPlan(fuel);
  for (const layer of layers)
    for (const key of Object.keys(base)) if (layer?.[key]) base[key] = layer[key];
  return base;
}

const period = (months: number) =>
  months % 12 === 0
    ? `${months / 12} ${months === 12 ? 'year' : 'years'}`
    : `${months} ${months === 1 ? 'month' : 'months'}`;
const amounts = ({ km, months }: PlanItem) =>
  [km ? `${km.toLocaleString('en-US')} km` : '', months ? period(months) : '']
    .filter(Boolean)
    .join(' or ');

function intervalText(key: string, item: PlanItem): string {
  const text = amounts(item);
  if (key === 'brakes') return text || 'Check at every service';
  if (key === 'ac') return text || 'Every April';
  if (key === 'battery' && !item.km && item.months)
    return item.months === 12 ? 'Test every year' : `Test every ${period(item.months)}`;
  return text;
}

export type MaintenanceRow = {
  key: string;
  label: string;
  interval: string;
  lastOn: string | null;
  lastKm: number | null;
  nextOn: string | null;
  nextKm: number | null;
  status: Status;
  /** True when this vehicle has its own interval for the item. */
  changed?: boolean;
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

/** One row per maintenance item in the plan. `services` must be newest first. */
export function maintenanceRows(
  services: ServiceLike[],
  currentKm: number | null,
  today: string,
  plan: Plan = defaultPlan(null),
): MaintenanceRow[] {
  const rows: MaintenanceRow[] = Object.entries(plan)
    .filter(([, item]) => item.use)
    .map(([key, item]) => {
      const last = services.find((service) => service.items.includes(key));
      const row: MaintenanceRow = {
        key,
        label: itemLabel(key),
        interval: intervalText(key, item),
        lastOn: last?.servicedOn ?? null,
        lastKm: last?.km ?? null,
        nextOn: null,
        nextKm: null,
        status: { level: 'none', label: 'Not entered' },
      };
      if (!last) return row;
      const numbered = item.km !== null || item.months !== null;
      if (key === 'brakes' && !numbered) {
        row.status =
          services[0] === last
            ? { level: 'green', label: 'OK' }
            : { level: 'amber', label: 'Check at next service' };
        return row;
      }
      if (key === 'ac' && !numbered) row.nextOn = nextAcDue(last.servicedOn);
      else if (item.months) row.nextOn = addMonths(last.servicedOn, item.months);
      if (item.km && last.km !== null) row.nextKm = last.km + item.km;
      row.status = dueStatus(row.nextOn, row.nextKm, currentKm, today);
      return row;
    });
  const rotation = rows.find((r) => r.key === 'tyre_rotation');
  const replacement = rows.find((r) => r.key === 'tyre_replacement');
  const others = rows.filter((r) => r !== rotation && r !== replacement);
  if (!rotation && !replacement) return others;
  return [...others, tyreRow(plan, rotation, replacement)];
}

/** Rotation and replacement show as one "Tyres" row, carrying the more urgent of the two. */
function tyreRow(
  plan: Plan,
  rotation?: MaintenanceRow,
  replacement?: MaintenanceRow,
): MaintenanceRow {
  const rank = { red: 0, amber: 1, green: 2, none: 3 };
  const urgent =
    !rotation || (replacement && rank[replacement.status.level] < rank[rotation.status.level])
      ? replacement!
      : rotation;
  const what = urgent === rotation ? 'Rotation' : 'Replacement';
  // New tyres also count as a rotation when they are the later of the two.
  const last =
    !rotation || (replacement?.lastOn && replacement.lastOn >= (rotation.lastOn ?? ''))
      ? replacement!
      : rotation;
  const status =
    urgent.status.level === 'red' || urgent.status.level === 'amber'
      ? { level: urgent.status.level, label: `${what} ${urgent.status.label.toLowerCase()}` }
      : urgent.status;
  const interval = [
    rotation ? `Rotate ${amounts(plan.tyre_rotation)}` : '',
    replacement ? `1.6 mm or ${amounts(plan.tyre_replacement)}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return {
    key: 'tyres',
    label: 'Tyres',
    interval,
    lastOn: last.lastOn,
    lastKm: last.lastKm,
    lastWhat: last.lastOn ? (last === rotation ? 'Rotated' : 'Replaced') : undefined,
    nextKm: rotation?.nextKm ?? null,
    nextOn: replacement?.nextOn ?? null,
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
