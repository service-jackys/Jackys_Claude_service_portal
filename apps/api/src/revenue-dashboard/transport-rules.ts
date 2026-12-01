// Transport rules (2-trip daily cap), modification #249.
//
// The master workbook carries the rule decided with the Head of Service on 11 Nov 2026 (the "new
// master"): a CSIDI invoice with more than 1 unit pays the regional trip charge (Dubai 60 / Sharjah 90),
// a single-unit CSIDI invoice pays no transport (its standard rate includes it), a mixed CSIDI + CSIDO
// invoice pays one regional charge on its CSIDO line, a delivery-only invoice pays its fee; per
// salesperson per day only the 2 highest installation transport charges are charged, delivery-only
// invoices are outside that cap. The new master keeps the old figures in the CSIDI columns
// "Transport Before Cap" / "Revenue Before Cap". An older master has no such columns: its Transport
// Charge / Proposed Revenue ARE the old figures.
//
// The portal lets an admin switch three toggles for the whole dashboard. This module works out, per
// invoice, the transport the workbook charged ("actual") and the transport under the toggles
// ("scenario"); the difference is applied to the invoice's carrying revenue line.

export interface TransportRules {
  dailyCap: boolean;
  deliveryOnlyCap: boolean;
  mixedInvoiceTransport: boolean;
  maxTrips: number;
}

export const NEW_MASTER_RULES: TransportRules = {
  dailyCap: true,
  deliveryOnlyCap: false,
  mixedInvoiceTransport: true,
  maxTrips: 2,
};

export type RulesPreset = 'new_master' | 'old_master' | 'custom';

/** Which master workbook logic a set of toggles reproduces. */
export function presetOf(r: TransportRules): RulesPreset {
  if (r.dailyCap && !r.deliveryOnlyCap && r.mixedInvoiceTransport && r.maxTrips === 2)
    return 'new_master';
  if (!r.dailyCap && r.mixedInvoiceTransport) return 'old_master';
  return 'custom';
}

export interface SheetRow {
  rowNo: number;
  data: Record<string, unknown>;
}

type Kind = 'installation' | 'delivery' | 'none';
type Carrier = 'CSIDI' | 'CSIDO' | null;

export interface InvoiceTransport {
  invoice: string;
  date: string;
  salesperson: string;
  kind: Kind;
  carrier: Carrier;
  csidiQty: number;
  mixedSingle: boolean;
  unitRevenue: number; // CSIDI unit prices + CSIII (never changed by the rules)
  carrierUnits: number; // unit prices on the carrying CSIDI row (its revenue minus transport); 0 for CSIDO
  charge: number; // trip charge before the cap, under the toggles
  rank: number | null; // rank within the salesperson's day, when the trip is subject to the cap
  charged: boolean;
  /** Salesmen on the invoice's lines (in line order). Two or more = a clubbed invoice. */
  salesmen: string[];
  /**
   * Clubbed invoice: the trip charge split equally between the salesmen. Each share is one trip in
   * that salesman's own day and is charged only if it ranks within his highest charges that day.
   * Empty for a single-salesman invoice.
   */
  shares: TripShare[];
  /** Part of the trip charge the daily cap left uncharged (the whole charge, or the dropped shares of a clubbed trip). */
  notCharged: number;
  actual: number; // transport / delivery fee the workbook charged on the carrying line(s)
  scenario: number; // transport / delivery fee under the toggles
  delta: number; // scenario - actual, applied to the carrying line
}

export interface TripShare {
  salesperson: string;
  share: number; // this salesman's part of the trip charge
  rank: number | null; // rank within his own day, when the trip is subject to the cap
  charged: boolean;
}

/** Equal split of a pool between n people to the fils; the last person takes the rounding remainder. */
export function splitEqually(pool: number, n: number): number[] {
  if (n <= 0) return [];
  const each = Math.floor((pool * 100) / n) / 100;
  const out = Array<number>(n).fill(each);
  out[n - 1] = money(pool - each * (n - 1));
  return out;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const money = (v: number) => Math.round(v * 100) / 100;

function before(data: Record<string, unknown>, newMaster: boolean) {
  return {
    transport: num(newMaster ? data['Transport Before Cap'] : data['Transport Charge']),
    revenue: num(newMaster ? data['Revenue Before Cap'] : data['Proposed Revenue']),
  };
}

function invoiceBefore(a: string | number, b: string | number) {
  if (typeof a === 'number' && typeof b === 'number') return a < b;
  return String(a).toLowerCase() < String(b).toLowerCase();
}

export function computeTransport(
  rows: SheetRow[],
  rules: TransportRules,
  /** Custom rates (#290): turns the charge the workbook made into the charge under the custom rates. */
  mapCharge?: (kind: 'installation' | 'delivery', charge: number) => number,
) {
  const ordered = [...rows].sort((a, b) => a.rowNo - b.rowNo);
  const workbookRule: 'new' | 'old' = ordered.some((r) => 'Revenue Before Cap' in r.data)
    ? 'new'
    : 'old';
  const newMaster = workbookRule === 'new';
  interface Line {
    invoice: string | number;
    date: string;
    salesperson: string;
    type: string;
    qty: number;
    bTransport: number;
    bRevenue: number;
    aTransport: number;
    aRevenue: number;
  }
  const byInvoice = new Map<string, Line[]>();
  for (const { data } of ordered) {
    const inv = data['Inv/Del No'];
    const date = data['Date'];
    if (inv === undefined || inv === null || inv === '') continue;
    if (typeof date !== 'string' || !DATE.test(date)) continue;
    const b = before(data, newMaster);
    const line: Line = {
      invoice: typeof inv === 'number' ? inv : String(inv),
      date,
      salesperson: String(data['Salesman'] ?? ''),
      type: String(data['Pricing Type'] ?? ''),
      qty: num(data['Calc Qty']),
      bTransport: b.transport,
      bRevenue: b.revenue,
      aTransport: num(data['Transport Charge']),
      aRevenue: num(data['Proposed Revenue']),
    };
    const key = String(line.invoice);
    (byInvoice.get(key) ?? byInvoice.set(key, []).get(key)!).push(line);
  }

  const invoices: (InvoiceTransport & { _inv: string | number })[] = [];
  for (const [key, lines] of byInvoice) {
    const first = lines[0];
    const types = new Set(lines.map((l) => l.type));
    const csidiQty = lines.filter((l) => l.type === 'CSIDI').reduce((s, l) => s + l.qty, 0);
    const csidiLines = lines.filter((l) => l.type === 'CSIDI');
    const csidoLines = lines.filter((l) => l.type === 'CSIDO');
    const unitRevenue =
      csidiLines.reduce((s, l) => s + l.bRevenue - l.bTransport, 0) +
      lines.filter((l) => l.type === 'CSIII').reduce((s, l) => s + l.bRevenue, 0);
    let kind: Kind = 'none';
    let carrier: Carrier = null;
    let charge = 0;
    let actual = 0;
    let carrierUnits = 0;
    const csidiTransport = csidiLines.reduce((s, l) => s + l.bTransport, 0);
    const csidoBefore = csidoLines.reduce((s, l) => s + l.bRevenue, 0);
    if (types.has('CSIDI') && csidiTransport > 0) {
      kind = 'installation';
      carrier = 'CSIDI';
      charge = csidiTransport;
      actual = csidiLines.reduce((s, l) => s + l.aTransport, 0);
      const row = csidiLines[0];
      carrierUnits = row.bRevenue - row.bTransport;
    } else if (types.has('CSIDI') && csidoBefore > 0) {
      kind = 'installation';
      carrier = 'CSIDO';
      charge = csidoBefore;
      actual = csidoLines.reduce((s, l) => s + l.aRevenue, 0);
    } else if (!types.has('CSIDI') && csidoBefore > 0) {
      kind = 'delivery';
      carrier = 'CSIDO';
      charge = csidoBefore;
      actual = csidoLines.reduce((s, l) => s + l.aRevenue, 0);
    }
    if (mapCharge && charge > 0 && (kind === 'installation' || kind === 'delivery'))
      charge = mapCharge(kind, charge);
    const mixedSingle = types.has('CSIDI') && types.has('CSIDO') && csidiQty <= 1;
    if (kind === 'installation' && mixedSingle && !rules.mixedInvoiceTransport) charge = 0;
    invoices.push({
      _inv: first.invoice,
      invoice: key,
      date: first.date,
      salesperson: first.salesperson,
      kind,
      carrier,
      csidiQty,
      mixedSingle,
      unitRevenue: money(unitRevenue),
      carrierUnits: money(carrierUnits),
      charge,
      rank: null,
      charged: true,
      salesmen: [...new Set(lines.map((l) => l.salesperson).filter((x) => x !== ''))],
      shares: [],
      notCharged: 0,
      actual: money(actual),
      scenario: 0,
      delta: 0,
    });
  }

  // A clubbed invoice (2+ salesmen) is one trip in each salesman's own day: the trip charge is split
  // equally and each share competes for that salesman's 2 highest charges. Otherwise one trip.
  interface Trip {
    inv: (typeof invoices)[number];
    salesperson: string;
    charge: number;
    rank: number;
    charged: boolean;
  }
  const days = new Map<string, Trip[]>();
  const tripsOf = new Map<(typeof invoices)[number], Trip[]>();
  for (const inv of invoices) {
    const capped =
      rules.dailyCap &&
      (inv.kind === 'installation' || (inv.kind === 'delivery' && rules.deliveryOnlyCap)) &&
      inv.charge > 0;
    const clubbed = inv.salesmen.length >= 2 && inv.charge > 0 && inv.kind !== 'none';
    const parts = clubbed
      ? splitEqually(inv.charge, inv.salesmen.length).map((c, i) => ({
          salesperson: inv.salesmen[i],
          charge: c,
        }))
      : [{ salesperson: inv.salesperson, charge: inv.charge }];
    const trips: Trip[] = parts.map((p) => ({ inv, ...p, rank: 0, charged: true }));
    tripsOf.set(inv, trips);
    if (!capped) continue;
    for (const t of trips) {
      const k = `${inv.date}|${t.salesperson}`;
      (days.get(k) ?? days.set(k, []).get(k)!).push(t);
    }
  }
  for (const trips of days.values())
    for (const t of trips) {
      t.rank =
        1 +
        trips.filter(
          (o) =>
            o.charge > t.charge || (o.charge === t.charge && invoiceBefore(o.inv._inv, t.inv._inv)),
        ).length;
      t.charged = t.rank <= rules.maxTrips;
    }
  for (const inv of invoices) {
    const trips = tripsOf.get(inv) ?? [];
    const inCap = trips.length > 0 && days.get(`${inv.date}|${trips[0].salesperson}`)?.includes(trips[0]);
    if (inCap) {
      inv.rank = trips[0].rank;
      inv.charged = trips.some((t) => t.charged);
    }
    if (trips.length > 1)
      inv.shares = trips.map((t) => ({
        salesperson: t.salesperson,
        share: t.charge,
        rank: days.get(`${inv.date}|${t.salesperson}`)?.includes(t) ? t.rank : null,
        charged: t.charged,
      }));
    inv.scenario = money(trips.reduce((s, t) => s + (t.charged ? t.charge : 0), 0));
    inv.notCharged = inCap
      ? money(trips.reduce((s, t) => s + (t.charged ? 0 : t.charge), 0))
      : 0;
    inv.delta = money(inv.scenario - inv.actual);
  }
  const clean = invoices.map(({ _inv, ...rest }) => rest);
  return {
    workbookRule,
    invoices: clean,
    /** One entry per capped trip: a clubbed invoice has one for each salesman, in that salesman's day. */
    trips: [...days.values()].flat().map((t) => ({
      invoice: t.inv.invoice,
      date: t.inv.date,
      salesperson: t.salesperson,
      charge: t.charge,
      rank: t.rank,
      charged: t.charged,
      clubbed: t.inv.shares.length > 1,
      kind: t.inv.kind,
      carrier: t.inv.carrier,
    })),
    capDays: [...days.values()].map((t) => t.map((i) => i.inv.invoice)),
  };
}

export type TransportComputation = ReturnType<typeof computeTransport>;

/** Revenue split for one period: what the workbook charged and what the toggles give. */
export function summarise(
  calc: TransportComputation,
  repairs: { CSIJW: number; CSIJO: number },
  inPeriod: (date: string) => boolean,
  maxTrips: number,
) {
  const inv = calc.invoices.filter((i) => inPeriod(i.date));
  const sum = (f: (i: InvoiceTransport) => number) => money(inv.reduce((s, i) => s + f(i), 0));
  const units = (type: 'CSIDI' | 'CSIII') => type; // documentation helper
  void units;
  const transportActual = sum((i) => (i.kind === 'installation' ? i.actual : 0));
  const transportNew = sum((i) => (i.kind === 'installation' ? i.scenario : 0));
  const feeActual = sum((i) => (i.kind === 'delivery' ? i.actual : 0));
  const feeNew = sum((i) => (i.kind === 'delivery' ? i.scenario : 0));
  const unitRevenue = sum((i) => i.unitRevenue);
  const workbookTotal = money(
    repairs.CSIJW + repairs.CSIJO + unitRevenue + transportActual + feeActual,
  );
  const currentTotal = money(repairs.CSIJW + repairs.CSIJO + unitRevenue + transportNew + feeNew);
  // Trips, not invoices: a clubbed invoice is one trip in each salesman's own day.
  const capped = calc.trips.filter((t) => inPeriod(t.date));
  const dayKeys = new Map<string, number>();
  for (const t of capped)
    dayKeys.set(`${t.date}|${t.salesperson}`, (dayKeys.get(`${t.date}|${t.salesperson}`) ?? 0) + 1);
  return {
    workbookTotal,
    currentTotal,
    change: money(currentTotal - workbookTotal),
    tripsNotCharged: capped.filter((i) => !i.charged).length,
    droppedCharges: money(capped.reduce((s, t) => s + (t.charged ? 0 : t.charge), 0)),
    daysOverCap: [...dayKeys.values()].filter((n) => n > maxTrips).length,
    byJobType: [
      {
        key: 'CSIJW',
        label: 'CSIJW - Warranty repairs',
        workbook: repairs.CSIJW,
        current: repairs.CSIJW,
      },
      {
        key: 'CSIJO',
        label: 'CSIJO - Non-warranty repairs',
        workbook: repairs.CSIJO,
        current: repairs.CSIJO,
      },
      {
        key: 'CSIDI_CSIII',
        label: 'CSIDI + CSIII - unit prices',
        workbook: unitRevenue,
        current: unitRevenue,
      },
      { key: 'CSIDO', label: 'CSIDO - Delivery-only fees', workbook: feeActual, current: feeNew },
      {
        key: 'TRANSPORT',
        label: 'Transport - trip charges',
        workbook: transportActual,
        current: transportNew,
      },
    ].map((r) => ({
      ...r,
      workbook: money(r.workbook),
      current: money(r.current),
      change: money(r.current - r.workbook),
    })),
  };
}

/**
 * Revenue line adjustments for one upload. The transport the workbook charged is read from the
 * stored revenue lines themselves (so a workbook whose Revenue Source was not recalculated in Excel
 * is still handled correctly): the carrying CSIDI line holds unit prices + transport, a carrying CSIDO
 * line holds the regional charge or the delivery fee. Lines must be in workbook order.
 */
export function lineAdjustments(
  calc: TransportComputation,
  lines: { id: string; invDelNo: string | null; jobType: string; workbookRevenue: number }[],
) {
  const byKey = new Map<string, typeof lines>();
  for (const l of lines) {
    if (!l.invDelNo || (l.jobType !== 'CSIDI' && l.jobType !== 'CSIDO')) continue;
    const k = `${l.invDelNo}|${l.jobType}`;
    (byKey.get(k) ?? byKey.set(k, []).get(k)!).push(l);
  }
  const out: { id: string; revenue: number }[] = [];
  let unmatched = 0;
  for (const inv of calc.invoices) {
    if (!inv.carrier) continue;
    const set = byKey.get(`${inv.invoice}|${inv.carrier}`);
    if (!set?.length) {
      unmatched += 1;
      continue;
    }
    const charged =
      inv.carrier === 'CSIDI'
        ? set[0].workbookRevenue - inv.carrierUnits
        : set.reduce((s, l) => s + l.workbookRevenue, 0);
    const delta = money(inv.scenario - charged);
    if (Math.abs(delta) >= 0.005)
      out.push({ id: set[0].id, revenue: money(set[0].workbookRevenue + delta) });
  }
  return { updates: out, unmatched };
}
